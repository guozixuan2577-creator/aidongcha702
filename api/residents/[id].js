import { getResidentProfile, loadTownState, publicResidentDetail } from "../../lib/town-core.js";

function setCors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "content-type,authorization,x-api-token");
}

function send(res, status, body) {
  setCors(res);
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(body));
}

function detailId(req) {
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
  if (req.method !== "GET") {
    return send(res, 405, { error: "Method not allowed." });
  }

  try {
    const state = await loadTownState();
    const id = detailId(req);
    const profile = getResidentProfile(state, id);
    if (!profile) return send(res, 404, { error: "Resident not found.", id });
    return send(res, 200, publicResidentDetail(profile));
  } catch (error) {
    return send(res, 500, {
      error: "Resident detail failed.",
      message: error instanceof Error ? error.message : String(error),
    });
  }
}
