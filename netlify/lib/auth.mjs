import { createHash, timingSafeEqual } from "node:crypto";

export const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

const hash = (s) => createHash("sha256").update(String(s)).digest();

// Devuelve una Response de error si la contraseña falta o no coincide; null si todo bien.
export function checkPassword(req) {
  const expected = process.env.APP_PASSWORD;
  if (!expected) return json(500, { code: "config_pw" });
  const given = req.headers.get("x-app-password") || "";
  if (!timingSafeEqual(hash(given), hash(expected))) return json(401, { code: "auth" });
  return null;
}
