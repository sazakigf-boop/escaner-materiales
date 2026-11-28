// Lee fotos con Gemini. La clave vive solo en la variable de entorno GEMINI_API_KEY.
// Si un modelo está saturado, prueba con el siguiente de la lista GEMINI_MODEL (separados por coma).
import { json, checkPassword } from "../lib/auth.mjs";
import { PROMPT, LIST_PROMPT } from "../lib/prompts.mjs";

const DEFAULT_MODELS = "gemini-3.6-flash,gemini-3.8-flash,gemini-3.5-flash-lite";
const TOTAL_MS = 55000; // Netlify permite 60 s por función

export default async (req) => {
  if (req.method !== "POST") return json(405, { code: "method" });
  const denied = checkPassword(req);
  if (denied) return denied;

  const key = process.env.GEMINI_API_KEY;
  if (!key) return json(500, { code: "config_key" });
  const models = (process.env.GEMINI_MODEL || DEFAULT_MODELS).split(",").map((m) => m.trim()).filter(Boolean);

  let body;
  try { body = await req.json(); } catch { return json(400, { code: "image_rejected" }); }
  const images = Array.isArray(body.images) ? body.images : [];
  const total = images.reduce((a, s) => a + (typeof s === "string" ? s.length : 1e9), 0);
  if (!images.length || images.length > 3 || total > 5.4e6) return json(400, { code: "image_rejected" });
  const prompt = body.kind === "conduce" ? LIST_PROMPT : body.kind === "hoja" ? PROMPT : null;
  if (!prompt) return json(400, { code: "image_rejected" });

  const generationConfig = { responseMimeType: "application/json", temperature: 0 };
  if (process.env.GEMINI_THINKING_LEVEL) generationConfig.thinkingConfig = { thinkingLevel: process.env.GEMINI_THINKING_LEVEL };
  const payload = JSON.stringify({
    contents: [{ role: "user", parts: [{ text: prompt }, ...images.map((data) => ({ inline_data: { mime_type: "image/jpeg", data } }))] }],
    generationConfig,
  });

  const started = Date.now();
  const seen = new Set(); // qué pasó con los modelos: "limit", "busy", "missing"
  for (const model of models) {
    const left = TOTAL_MS - (Date.now() - started);
    if (left < 8000) { seen.add("busy"); break; }
    let res;
    try {
      res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": key },
        body: payload,
        signal: AbortSignal.timeout(Math.min(30000, left)),
      });
    } catch (e) {
      console.error("Gemini sin respuesta", model, e && e.name);
      seen.add("busy");
      continue;
    }

    if (res.status === 429) { seen.add("limit"); continue; } // límite de este modelo: se pasa al siguiente, sin repetir
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      console.error("Gemini", model, res.status, detail.slice(0, 500));
      if (res.status === 403 || /API key/i.test(detail)) return json(502, { code: "config_key" });
      if (res.status === 400) return json(502, { code: "image_rejected" });
      seen.add(res.status === 404 ? "missing" : "busy");
      continue;
    }

    const out = await res.json().catch(() => null);
    const cand = out && out.candidates && out.candidates[0];
    const text = cand && cand.content && cand.content.parts ? cand.content.parts.map((p) => p.text || "").join("") : "";
    if (!text) return json(502, { code: "refused" });
    try {
      const data = JSON.parse(text.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, ""));
      return json(200, { data, model });
    } catch {
      return json(502, { code: "invalid_json" });
    }
  }

  // Ningún modelo respondió.
  if (seen.has("busy")) return json(502, { code: "busy" });
  if (seen.has("limit")) return json(429, { code: "rate_limited" });
  return json(502, { code: "model" });
};

export const config = { path: "/api/leer" };
