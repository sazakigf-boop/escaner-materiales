// Guarda el reporte en curso en Netlify Blobs para que celular y PC vean lo mismo.
// Cada guardado sube el número de revisión; si alguien guarda con una revisión vieja, se rechaza (409).
import { getStore } from "@netlify/blobs";
import { json, checkPassword } from "../lib/auth.mjs";

export default async (req) => {
  const denied = checkPassword(req);
  if (denied) return denied;
  const store = getStore({ name: "escaner", consistency: "strong" });
  const current = async () => (await store.get("reporte", { type: "json" })) || { rev: 0, state: null };

  if (req.method === "GET") {
    const cur = await current();
    const since = Number(new URL(req.url).searchParams.get("rev"));
    if (since === cur.rev) return json(200, { rev: cur.rev, same: true });
    return json(200, cur);
  }
  if (req.method === "PUT") {
    let body;
    try { body = await req.json(); } catch { return json(400, { code: "bad" }); }
    if (!body || typeof body.state !== "object" || body.state === null || !Array.isArray(body.state.rows)) return json(400, { code: "bad" });
    if (JSON.stringify(body.state).length > 2_000_000) return json(413, { code: "too_big" });
    const cur = await current();
    if (Number(body.baseRev) !== cur.rev) return json(409, cur); // otro dispositivo guardó antes
    const next = { rev: cur.rev + 1, state: body.state };
    await store.setJSON("reporte", next);
    return json(200, { rev: next.rev });
  }
  return json(405, { code: "method" });
};

export const config = { path: "/api/reporte" };
