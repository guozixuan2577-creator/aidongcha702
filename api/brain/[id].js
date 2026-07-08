import { requireBrainAuth, residentBrain, loadTownState } from "../../lib/town-core.js";

function setCors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "content-type,authorization,x-api-token");
}

function send(res, status, body) {
  setCors(res);
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") {
    try {
      return JSON.parse(req.body);
    } catch {
      return {};
    }
  }
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf-8"));
  } catch {
    return {};
  }
}

function residentId(req) {
  if (req.query?.id) {
    const id = Array.isArray(req.query.id) ? req.query.id[0] : req.query.id;
    return decodeURIComponent(String(id || ""));
  }
  const url = new URL(req.url || "/", "http://localhost");
  return decodeURIComponent(url.pathname.split("/").filter(Boolean).pop() || "");
}

export default async function handler(req, res) {
  setCors(res);
  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }
  if (req.method !== "POST") return send(res, 405, { error: "Method not allowed." });
  if (!requireBrainAuth(req.headers)) {
    return send(res, 401, { error: "Unauthorized", message: "A valid API_TOKEN is required." });
  }

  try {
    const body = await readBody(req);
    const id = residentId(req);
    if (!id) return send(res, 400, { error: "resident_id is required." });
    if (!body.question) return send(res, 400, { error: "question is required." });
    const state = await loadTownState();
    const result = await residentBrain({
      state,
      respondentId: id,
      question: body.question,
      context: body.context || "",
      outputLanguage: body.output_language || "zh",
      coverageMode: body.coverage_mode || "broad",
      subjectivityLevel: body.subjectivity_level ?? 50,
      debug: Boolean(body.debug),
    });
    return send(res, result.status, result.body);
  } catch (error) {
    return send(res, 500, {
      error: "Resident brain failed.",
      message: error instanceof Error ? error.message : String(error),
    });
  }
}
