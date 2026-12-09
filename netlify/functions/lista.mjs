// Guarda y devuelve la lista de materiales en Netlify Blobs.
// Ver la lista pide el permiso "ver"; cambiarla pide el permiso "editar". Se revisa aquí, en el servidor.
import { getStore } from "@netlify/blobs";
import { json, auth, logEvent } from "../lib/auth.mjs";

export default async (req) => {
  if (req.method !== "GET" && req.method !== "PUT") return json(405, { code: "method" });
  const a = await auth(req, req.method === "PUT" ? "editar" : "ver");
  if (a.error) return a.error;
  const store = getStore({ name: "escaner", consistency: "strong" });

  if (req.method === "GET") {
    const text = await store.get("lista", { type: "text" });
    return json(200, text === null ? { exists: false, text: "" } : { exists: true, text });
  }
  let body;
  try { body = await req.json(); } catch { return json(400, { code: "bad" }); }
  if (!body || typeof body.text !== "string") return json(400, { code: "bad" });
  if (body.text.length > 3_000_000) return json(413, { code: "too_big" });
  await store.set("lista", body.text);
  await logEvent(a.st, { tipo: "lista", usuario: a.me.name, detalle: `${body.text ? body.text.split("\n").length : 0} materiales guardados` });
  return json(200, { ok: true });
};

export const config = { path: "/api/lista" };
