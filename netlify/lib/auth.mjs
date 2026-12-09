// Seguridad del servidor: sesiones firmadas, claves con hash, permisos, límites, bloqueo y registro.
// Los secretos (ADMIN_PASSWORD, SESSION_SECRET) viven SOLO en las variables de entorno de Netlify.
import { createHash, createHmac, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { getStore } from "@netlify/blobs";

const scrypt = promisify(scryptCb);
const SCRYPT = { N: 16384, r: 8, p: 1 };

export const ADMIN = "admin";
export const COOKIE = "sesion";
const TTL = { admin: 12 * 3600, user: 7 * 24 * 3600 }; // segundos que dura una sesión
export const ALL = { ver: true, escaner: true, editar: true };

export const json = (status, body, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });

// Todo lo de seguridad (usuarios, sesiones, registro) va en un almacén aparte de la lista.
export const secure = () => getStore({ name: "seguridad", consistency: "strong" });

/* ----- utilidades ----- */
const sha = (s) => createHash("sha256").update(String(s)).digest();
const same = (a, b) => timingSafeEqual(sha(a), sha(b));
export const sameText = same;
const secret = () => {
  const s = process.env.SESSION_SECRET || "";
  return s.length >= 32 ? s : null;
};
const sign = (data) => createHmac("sha256", secret()).update(data).digest("base64url");
const adminStamp = () => createHmac("sha256", secret()).update("admin|" + (process.env.ADMIN_PASSWORD || "")).digest("base64url").slice(0, 16);

// Fecha de hoy en República Dominicana (para contar las fotos por día).
export const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santo_Domingo" }).format(new Date());

export const cleanName = (v) => {
  const n = String(v ?? "").trim().toLowerCase();
  return /^[a-z0-9._-]{3,30}$/.test(n) ? n : null;
};
export const goodPass = (v) => typeof v === "string" && v.length >= 8 && v.length <= 200;
// Reglas de permisos: escáner y editar necesitan "ver la lista".
export function normPerms(p) {
  p = p && typeof p === "object" ? p : {};
  const ver = p.ver === true;
  return { ver, escaner: ver && p.escaner === true, editar: ver && p.editar === true };
}
export const newVersion = () => randomBytes(8).toString("hex");

/* ----- claves con hash (scrypt + sal propia) ----- */
export async function hashPassword(pw) {
  const salt = randomBytes(16);
  const key = await scrypt(pw, salt, 64, SCRYPT);
  return `s1$${salt.toString("hex")}$${key.toString("hex")}`;
}
export async function verifyPassword(pw, stored) {
  const [v, salt, hash] = String(stored || "").split("$");
  if (v !== "s1" || !salt || !hash) return false;
  const key = await scrypt(String(pw), Buffer.from(salt, "hex"), 64, SCRYPT);
  const want = Buffer.from(hash, "hex");
  return want.length === key.length && timingSafeEqual(want, key);
}
// Cuando el nombre no existe se gasta el mismo tiempo, para que no se pueda saber qué nombres existen.
export const burn = (pw) => scrypt(String(pw), Buffer.alloc(16), 64, SCRYPT).then(() => false);

/* ----- sesión en cookie firmada ----- */
export function makeCookie(role, name, ep, sv) {
  const body = Buffer.from(JSON.stringify({
    u: name, r: role, ep, sv, exp: Math.floor(Date.now() / 1000) + TTL[role],
    ...(role === "admin" ? { ap: adminStamp() } : {}),
  })).toString("base64url");
  return `${COOKIE}=${body}.${sign(body)}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${TTL[role]}`;
}
export const clearCookie = () => `${COOKIE}=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0`;

function readCookie(req) {
  for (const part of (req.headers.get("cookie") || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === COOKIE) return part.slice(i + 1).trim();
  }
  return "";
}
export function readSession(req) {
  if (!secret()) return null;
  const [body, sig] = readCookie(req).split(".");
  if (!body || !sig || !same(sig, sign(body))) return null;
  try {
    const s = JSON.parse(Buffer.from(body, "base64url").toString());
    return s && typeof s.u === "string" && s.exp > Date.now() / 1000 ? s : null;
  } catch { return null; }
}

// Pide que el origen de la petición sea esta misma página (defensa extra contra CSRF).
export function sameOrigin(req) {
  if (req.method === "GET" || req.method === "HEAD") return true;
  const o = req.headers.get("origin");
  if (!o) return true;
  try { return new URL(o).host === new URL(req.url).host; } catch { return false; }
}

export async function getConfig(st) {
  const c = (await st.get("config", { type: "json" })) || {};
  return { epoch: Number(c.epoch) || 0, limiteDefecto: Number.isInteger(c.limiteDefecto) ? c.limiteDefecto : 30 };
}

// Revisa en el servidor: sesión válida, usuario activo y permiso. Devuelve { error } o { me, st, cfg }.
export async function auth(req, perm) {
  if (!secret()) return { error: json(500, { code: "config_secret" }) };
  if (!sameOrigin(req)) return { error: json(403, { code: "forbidden" }) };
  const s = readSession(req);
  if (!s) return { error: json(401, { code: "auth" }) };
  const st = secure();
  const cfg = await getConfig(st);
  if (s.ep !== cfg.epoch) return { error: json(401, { code: "auth" }) };
  if (s.r === "admin") {
    if (s.u !== ADMIN || !process.env.ADMIN_PASSWORD || !same(s.ap || "", adminStamp())) return { error: json(401, { code: "auth" }) };
    return { me: { name: ADMIN, role: "admin", perms: ALL, limit: null }, st, cfg };
  }
  const u = await st.get("usuario/" + s.u, { type: "json" });
  if (!u || u.activo !== true || u.sv !== s.sv) return { error: json(401, { code: "auth" }) };
  const perms = normPerms(u.perms);
  if (perm === "admin" || (perm && !perms[perm])) return { error: json(403, { code: "forbidden" }) };
  return { me: { name: u.nombre, role: "user", perms, limit: Number.isInteger(u.limite) ? u.limite : null }, st, cfg };
}
export const adminOnly = async (req) => {
  const a = await auth(req);
  return a.error ? a : a.me.role === "admin" ? a : { error: json(403, { code: "forbidden" }) };
};

/* ----- límite de fotos por día ----- */
export async function usedToday(st, name) {
  return Number(await st.get(`uso/${name}/${today()}`, { type: "text" })) || 0;
}
export const maxPhotos = (me, cfg) => (me.limit ?? cfg.limiteDefecto);
export async function reservePhoto(st, me, cfg) {
  if (me.role === "admin") return { ok: true, key: null, used: null, max: null };
  const key = `uso/${me.name}/${today()}`;
  const used = Number(await st.get(key, { type: "text" })) || 0, max = maxPhotos(me, cfg);
  if (used >= max) return { ok: false, used, max };
  await st.set(key, String(used + 1));
  return { ok: true, key, used: used + 1, max };
}
export async function refundPhoto(st, r) {
  if (!r.key) return;
  const used = Number(await st.get(r.key, { type: "text" })) || 0;
  await st.set(r.key, String(Math.max(0, used - 1)));
}

/* ----- bloqueo por intentos fallidos ----- */
const WINDOW = 15 * 60 * 1000;
export const idKey = (kind, v) => `fallos/${kind}-${sha(v).toString("hex").slice(0, 32)}`;
const tries = async (st, k) => (await st.get(k, { type: "json" })) || { n: 0, first: 0, until: 0 };
export async function lockedMs(st, keys) {
  const now = Date.now();
  let left = 0;
  for (const k of keys) { const r = await tries(st, k); if (r.until > now) left = Math.max(left, r.until - now); }
  return left;
}
// limits: [[clave, máximo], ...]. Devuelve true si este fallo activó un bloqueo.
export async function registerFail(st, limits) {
  const now = Date.now();
  let locked = false;
  for (const [k, max] of limits) {
    let r = await tries(st, k);
    if (now - r.first > WINDOW || (r.until && r.until <= now)) r = { n: 0, first: now, until: 0 };
    r.n++;
    if (r.n >= max) { r.until = now + WINDOW; locked = true; }
    await st.setJSON(k, r);
  }
  return locked;
}

/* ----- registro (una entrada por evento, para no pisarse entre sí) ----- */
export async function logEvent(st, ev) {
  const t = new Date().toISOString();
  try { await st.setJSON(`log/${t}-${randomBytes(3).toString("hex")}`, { t, ...ev }); } catch (e) { console.error("registro", e && e.name); }
}
// Última entrada y última foto de cada usuario. Va aparte del registro del usuario para no pisar lo que cambie el administrador.
export async function touch(st, name, field) {
  try {
    const cur = (await st.get(`actividad/${name}`, { type: "json" })) || {};
    await st.setJSON(`actividad/${name}`, { ...cur, [field]: new Date().toISOString() });
  } catch (e) { console.error("actividad", e && e.name); }
}
