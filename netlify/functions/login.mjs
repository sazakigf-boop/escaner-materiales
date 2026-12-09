// Entrada con nombre y clave. El administrador entra con el nombre "admin" y la clave de ADMIN_PASSWORD.
import {
  ADMIN, json, secure, getConfig, cleanName, verifyPassword, burn, sameText, makeCookie,
  idKey, lockedMs, registerFail, logEvent, touch, normPerms, usedToday, maxPhotos, ALL, sameOrigin,
} from "../lib/auth.mjs";

const MAX_PAIR = 5;  // fallos seguidos con el mismo nombre desde el mismo equipo
const MAX_IP = 30;   // fallos seguidos de una misma red

export default async (req, context) => {
  if (req.method !== "POST") return json(405, { code: "method" });
  if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) return json(500, { code: "config_secret" });
  if (!sameOrigin(req)) return json(403, { code: "forbidden" });

  let body;
  try { body = await req.json(); } catch { return json(400, { code: "bad" }); }
  const typed = String((body && body.usuario) ?? "").trim().toLowerCase().slice(0, 40);
  const pw = String((body && body.clave) ?? "").slice(0, 200);
  if (!typed || !pw) return json(400, { code: "bad" });

  const ip = (context && context.ip) || (req.headers.get("x-nf-client-connection-ip") || "?");
  const st = secure();
  const pair = idKey("par", ip + "|" + typed), net = idKey("ip", ip);

  const left = await lockedMs(st, [pair, net]);
  if (left) return json(429, { code: "locked", minutos: Math.ceil(left / 60000) });

  const name = cleanName(typed);
  let ok = false, user = null;
  if (name === ADMIN) {
    if (!process.env.ADMIN_PASSWORD) return json(500, { code: "config_admin" });
    ok = sameText(pw, process.env.ADMIN_PASSWORD);
  } else {
    user = name ? await st.get("usuario/" + name, { type: "json" }) : null;
    ok = user ? await verifyPassword(pw, user.hash) : await burn(pw);
  }

  if (!ok) {
    const locked = await registerFail(st, [[pair, MAX_PAIR], [net, MAX_IP]]);
    await logEvent(st, { tipo: locked ? "bloqueo" : "fallo", usuario: typed, ip });
    return locked ? json(429, { code: "locked", minutos: 15 }) : json(401, { code: "bad_login" });
  }
  await st.delete(pair);

  if (user && user.activo !== true) {
    await logEvent(st, { tipo: "desactivado", usuario: name, ip });
    return json(403, { code: "disabled" });
  }

  const cfg = await getConfig(st);
  const isAdmin = name === ADMIN;
  const me = isAdmin
    ? { name: ADMIN, role: "admin", perms: ALL, limit: null }
    : { name, role: "user", perms: normPerms(user.perms), limit: Number.isInteger(user.limite) ? user.limite : null };
  await logEvent(st, { tipo: "entro", usuario: me.name, ip });
  if (!isAdmin) await touch(st, name, "entrada");

  return json(200, {
    me,
    cuota: isAdmin ? null : { usadas: await usedToday(st, name), maximo: maxPhotos(me, cfg) },
  }, { "set-cookie": makeCookie(me.role, me.name, cfg.epoch, isAdmin ? "" : user.sv) });
};

export const config = { path: "/api/login" };
