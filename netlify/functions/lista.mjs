// Guarda y devuelve la lista de materiales en Netlify Blobs.
import { getStore } from "@netlify/blobs";
import { json, checkPassword } from "../lib/auth.mjs";

export default async (req) => {
  const denied = checkPassword(req);
  if (denied) return denied;
  const store = getStore({ name: "escaner", consistency: "strong" });

  if (req.method === "GET") {
    const text = await store.get("lista", { type: "text" });
    return json(200, text === null ? { exists: false, text: "" } : { exists: true, text });
  }
  if (req.method === "PUT") {
    let body;
    try { body = await req.json(); } catch { return json(400, { code: "bad" }); }
    if (typeof body.text !== "string") return json(400, { code: "bad" });
    if (body.text.length > 3_000_000) return json(413, { code: "too_big" });
    await store.set("lista", body.text);
    return json(200, { ok: true });
  }
  return json(405, { code: "method" });
};

export const config = { path: "/api/lista" };
