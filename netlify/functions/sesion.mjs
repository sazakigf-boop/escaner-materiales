// GET: quién soy y qué puedo hacer (lo revisa el servidor). DELETE: salir.
import { auth, json, secure, clearCookie, readSession, logEvent, usedToday, maxPhotos, sameOrigin } from "../lib/auth.mjs";

export default async (req) => {
  if (req.method === "GET") {
    const a = await auth(req);
    if (a.error) return a.error;
    const { me, st, cfg } = a;
    return json(200, {
      me,
      cuota: me.role === "admin" ? null : { usadas: await usedToday(st, me.name), maximo: maxPhotos(me, cfg) },
    });
  }
  if (req.method === "DELETE") {
    if (!sameOrigin(req)) return json(403, { code: "forbidden" });
    const s = readSession(req);
    if (s) await logEvent(secure(), { tipo: "salio", usuario: s.u });
    return json(200, { ok: true }, { "set-cookie": clearCookie() });
  }
  return json(405, { code: "method" });
};

export const config = { path: "/api/sesion" };
