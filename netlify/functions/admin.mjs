// Panel de administrador. Solo entra la sesión del administrador; el servidor lo revisa en cada llamada.
import {
  ADMIN, adminOnly, json, cleanName, goodPass, normPerms, hashPassword, newVersion, logEvent, makeCookie, today,
} from "../lib/auth.mjs";

const limitOf = (v) => (v === null || v === "" || v === undefined ? null : Number.isInteger(v) && v >= 0 && v <= 1000 ? v : undefined);
const ago = (days) => new Date(Date.now() - days * 864e5);
const dayKey = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santo_Domingo" }).format(d);

async function users(st, cfg) {
  const names = (await st.list({ prefix: "usuario/" })).blobs.map((b) => b.key.slice(8));
  const usage = (await st.list({ prefix: "uso/" })).blobs.map((b) => b.key);
  const since = dayKey(ago(6)), now = today();
  return Promise.all(names.map(async (n) => {
    const u = await st.get("usuario/" + n, { type: "json" });
    const act = (await st.get("actividad/" + n, { type: "json" })) || {};
    const mine = usage.filter((k) => k.startsWith(`uso/${n}/`) && k.slice(-10) >= since);
    const counts = await Promise.all(mine.map(async (k) => [k.slice(-10), Number(await st.get(k, { type: "text" })) || 0]));
    return {
      nombre: n, activo: u.activo === true, permisos: normPerms(u.perms), limite: Number.isInteger(u.limite) ? u.limite : null,
      hoy: counts.filter(([d]) => d === now).reduce((a, [, c]) => a + c, 0), semana: counts.reduce((a, [, c]) => a + c, 0),
      creado: u.creado || "", entrada: act.entrada || "", foto: act.foto || "",
    };
  }));
}

async function events(st) {
  const keys = (await st.list({ prefix: "log/" })).blobs.map((b) => b.key).sort();
  const old = keys.filter((k) => k < "log/" + ago(60).toISOString()).slice(0, 300); // se borra lo de más de 60 días
  await Promise.all(old.map((k) => st.delete(k)));
  const last = keys.slice(old.length).slice(-120).reverse();
  return (await Promise.all(last.map((k) => st.get(k, { type: "json" })))).filter(Boolean);
}

export default async (req) => {
  const a = await adminOnly(req);
  if (a.error) return a.error;
  const { st, cfg } = a;

  if (req.method === "GET") {
    const what = new URL(req.url).searchParams.get("ver");
    if (what === "registro") return json(200, { eventos: await events(st) });
    return json(200, { usuarios: await users(st, cfg), limiteDefecto: cfg.limiteDefecto });
  }
  if (req.method !== "POST") return json(405, { code: "method" });

  let b;
  try { b = await req.json(); } catch { return json(400, { code: "bad" }); }
  if (!b || typeof b !== "object") return json(400, { code: "bad" });
  const note = (texto) => logEvent(st, { tipo: "admin", usuario: ADMIN, detalle: texto });
  const name = b.nombre === undefined ? null : cleanName(b.nombre);
  const find = async () => (name ? st.get("usuario/" + name, { type: "json" }) : null);

  switch (b.accion) {
    case "crear": {
      if (!name || name === ADMIN) return json(400, { code: "bad_name" });
      if (!goodPass(b.clave)) return json(400, { code: "bad_pass" });
      const limite = limitOf(b.limite);
      if (limite === undefined) return json(400, { code: "bad_limit" });
      if (await find()) return json(409, { code: "exists" });
      await st.setJSON("usuario/" + name, {
        nombre: name, hash: await hashPassword(b.clave), activo: true, perms: normPerms(b.permisos), limite,
        sv: newVersion(), creado: new Date().toISOString(),
      });
      await note(`creó al usuario ${name}`);
      return json(200, { ok: true });
    }
    case "cambiar": {
      const u = await find();
      if (!u) return json(404, { code: "nouser" });
      if (b.activo !== undefined) {
        if (typeof b.activo !== "boolean") return json(400, { code: "bad" });
        if (b.activo !== u.activo) { u.activo = b.activo; u.sv = newVersion(); await note(`${b.activo ? "activó" : "desactivó"} a ${name}`); }
      }
      if (b.permisos !== undefined) { u.perms = normPerms(b.permisos); await note(`cambió los permisos de ${name}`); }
      if (b.limite !== undefined) {
        const limite = limitOf(b.limite);
        if (limite === undefined) return json(400, { code: "bad_limit" });
        u.limite = limite; await note(`cambió el límite de fotos de ${name}`);
      }
      await st.setJSON("usuario/" + name, u);
      return json(200, { ok: true });
    }
    case "clave": {
      const u = await find();
      if (!u) return json(404, { code: "nouser" });
      if (!goodPass(b.clave)) return json(400, { code: "bad_pass" });
      u.hash = await hashPassword(b.clave); u.sv = newVersion();
      await st.setJSON("usuario/" + name, u);
      await note(`cambió la clave de ${name}`);
      return json(200, { ok: true });
    }
    case "cerrar_usuario": {
      const u = await find();
      if (!u) return json(404, { code: "nouser" });
      u.sv = newVersion();
      await st.setJSON("usuario/" + name, u);
      await note(`cerró las sesiones de ${name}`);
      return json(200, { ok: true });
    }
    case "borrar": {
      if (!(await find())) return json(404, { code: "nouser" });
      await st.delete("usuario/" + name); await st.delete("actividad/" + name);
      await note(`borró al usuario ${name}`);
      return json(200, { ok: true });
    }
    case "limite_defecto": {
      const n = b.limite;
      if (!Number.isInteger(n) || n < 0 || n > 1000) return json(400, { code: "bad_limit" });
      await st.setJSON("config", { ...cfg, limiteDefecto: n });
      await note(`cambió el límite normal a ${n} fotos por día`);
      return json(200, { ok: true });
    }
    case "cerrar_todas": {
      // Sube el número de época: todas las sesiones anteriores dejan de valer. La del administrador se renueva.
      const next = { ...cfg, epoch: cfg.epoch + 1 };
      await st.setJSON("config", next);
      await note("cerró todas las sesiones");
      return json(200, { ok: true }, { "set-cookie": makeCookie("admin", ADMIN, next.epoch, "") });
    }
    default:
      return json(400, { code: "bad" });
  }
};

export const config = { path: "/api/admin" };
