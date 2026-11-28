// Lee fotos con Gemini. La clave vive solo en la variable de entorno GEMINI_API_KEY.
import { json, checkPassword } from "../lib/auth.mjs";
import { PROMPT, LIST_PROMPT } from "../lib/prompts.mjs";

export default async (req) => {
  if (req.method !== "POST") return json(405, { code: "method" });
  const denied = checkPassword(req);
  if (denied) return denied;

  const key = process.env.GEMINI_API_KEY;
  if (!key) return json(500, { code: "config_key" });
  const model = process.env.GEMINI_MODEL || "gemini-3.6-flash";

  let body;
  try { body = await req.json(); } catch { return json(400, { code: "image_rejected" }); }
  const images = Array.isArray(body.images) ? body.images : [];
  const total = images.reduce((a, s) => a + (typeof s === "string" ? s.length : 1e9), 0);
  if (!images.length || images.length > 3 || total > 5.4e6) return json(400, { code: "image_rejected" });
  const prompt = body.kind === "conduce" ? LIST_PROMPT : body.kind === "hoja" ? PROMPT : null;
  if (!prompt) return json(400, { code: "image_rejected" });

  const generationConfig = { responseMimeType: "application/json", temperature: 0 };
  if (process.env.GEMINI_THINKING_LEVEL) generationConfig.thinkingConfig = { thinkingLevel: process.env.GEMINI_THINKING_LEVEL };

  let res;
  try {
    res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }, ...images.map((data) => ({ inline_data: { mime_type: "image/jpeg", data } }))] }],
        generationConfig,
      }),
      signal: AbortSignal.timeout(52000),
    });
  } catch (e) {
    return json(504, { code: e && e.name === "TimeoutError" ? "timeout" : "network" });
  }

  if (res.status === 429) return json(429, { code: "rate_limited" }); // sin reintentos
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    console.error("Gemini", res.status, detail.slice(0, 500));
    if (res.status === 404) return json(502, { code: "model" });
    if (res.status === 403 || /API key/i.test(detail)) return json(502, { code: "config_key" });
    if (res.status === 400) return json(502, { code: "image_rejected" });
    return json(502, { code: "busy" });
  }

  const out = await res.json().catch(() => null);
  const cand = out && out.candidates && out.candidates[0];
  const text = cand && cand.content && cand.content.parts ? cand.content.parts.map((p) => p.text || "").join("") : "";
  if (!text) return json(502, { code: "refused" });
  try {
    const data = JSON.parse(text.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, ""));
    return json(200, { data });
  } catch {
    return json(502, { code: "invalid_json" });
  }
};

export const config = { path: "/api/leer" };
