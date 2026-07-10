import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const dataDir = path.join(rootDir, "data", "processed");
const residentProfileDir = path.join(dataDir, "residents");
const blobKnowledgePrefix = "knowledge/";
const blobResearchProjectPrefix = "research-projects/";
const blobUserImportPrefix = "user-imports/";
const blobResidentProfilePrefix = "resident-profiles/";
const blobResidentEvidencePrefix = "resident-evidence/";
const blobSurveyImportPrefix = "survey-imports/";
const blobAudioImportPrefix = "audio-imports/";
const blobResidentDeletionPrefix = "resident-deletions/";

let cachedState = null;

async function readJson(filePath, fallback) {
  try {
    return JSON.parse(await fs.readFile(filePath, "utf-8"));
  } catch {
    return fallback;
  }
}

async function loadResidentProfiles() {
  const map = new Map();
  try {
    const files = await fs.readdir(residentProfileDir);
    for (const file of files.filter((name) => name.endsWith(".json"))) {
      const profile = await readJson(path.join(residentProfileDir, file), null);
      if (profile?.respondent_id) map.set(profile.respondent_id, profile);
    }
  } catch {
    // Vercel can still boot if detailed resident files are missing.
  }
  return map;
}

function hasBlobStorage() {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN);
}

function isVercelRuntime() {
  return Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
}

async function blobSdk() {
  try {
    return await import("@vercel/blob");
  } catch (error) {
    throw new Error(
      `Vercel Blob SDK is not available. Install @vercel/blob before using online knowledge imports. ${error.message}`,
    );
  }
}

async function loadBlobKnowledge() {
  if (!hasBlobStorage()) return [];
  return loadBlobJsonRecords(blobKnowledgePrefix, (item) => item?.market_id);
}

async function saveBlobJson(pathname, payload, allowOverwrite = false) {
  const { put } = await blobSdk();
  await put(pathname, JSON.stringify(payload, null, 2), {
    access: "public",
    allowOverwrite,
    contentType: "application/json; charset=utf-8",
  });
  return { storage: "vercel_blob", pathname };
}

async function deleteBlobPaths(pathnames = []) {
  if (!hasBlobStorage()) return;
  const paths = pathnames.filter(Boolean);
  if (!paths.length) return;
  const { del } = await blobSdk();
  await del(paths);
}

async function loadBlobJsonRecords(prefix, predicate = Boolean) {
  if (!hasBlobStorage()) return [];
  const { list } = await blobSdk();
  const items = [];
  let cursor;
  do {
    const page = await list({ prefix, cursor });
    for (const blob of page.blobs || []) {
      const pathname = blob.pathname || "";
      if (!pathname.endsWith(".json")) continue;
      try {
        const response = await fetch(blob.url);
        const text = await response.text();
        const parsed = JSON.parse(text);
        if (predicate(parsed)) items.push(parsed);
      } catch {
        // Ignore malformed imported blobs instead of breaking the whole app.
      }
    }
    cursor = page.cursor;
  } while (cursor);
  return items;
}

function mergeByKey(baseItems, overlayItems, keyGetter) {
  const map = new Map();
  for (const item of baseItems || []) {
    const key = keyGetter(item);
    if (key) map.set(key, item);
  }
  for (const item of overlayItems || []) {
    const key = keyGetter(item);
    if (key) map.set(key, item);
  }
  return [...map.values()];
}

function mapProfiles(profiles = []) {
  const map = new Map();
  for (const profile of profiles) {
    if (profile?.respondent_id) map.set(profile.respondent_id, profile);
  }
  return map;
}

function applyImportedProjectCounts(projects = [], importedUsers = []) {
  const counts = new Map();
  for (const item of importedUsers) {
    if (!item?.project_id) continue;
    const current = counts.get(item.project_id) || { qualitative: 0, quantitative: 0 };
    if (item.user_type === "qualitative") current.qualitative += 1;
    if (item.user_type === "quantitative") current.quantitative += 1;
    counts.set(item.project_id, current);
  }
  return projects.map((project) => {
    const count = counts.get(project.project_id);
    if (!count) return project;
    return {
      ...project,
      qualitative_user_count: Number(project.qualitative_user_count || 0) + count.qualitative,
      quantitative_user_count: Number(project.quantitative_user_count || 0) + count.quantitative,
    };
  });
}

function removeImportedProjectCounts(projects = [], importedUsers = []) {
  const counts = new Map();
  for (const item of importedUsers || []) {
    if (!item?.project_id) continue;
    const current = counts.get(item.project_id) || { qualitative: 0, quantitative: 0 };
    if (item.user_type === "qualitative") current.qualitative += 1;
    if (item.user_type === "quantitative") current.quantitative += 1;
    counts.set(item.project_id, current);
  }
  return projects.map((project) => {
    const count = counts.get(project.project_id);
    if (!count) return project;
    return {
      ...project,
      qualitative_user_count: Math.max(0, Number(project.qualitative_user_count || 0) - count.qualitative),
      quantitative_user_count: Math.max(0, Number(project.quantitative_user_count || 0) - count.quantitative),
    };
  });
}

function deletedResidentIds(deletions = []) {
  return new Set(
    (deletions || [])
      .map((item) => item?.respondent_id || item?.resident_id)
      .filter(Boolean),
  );
}

function removeDeletedResidentsFromProfiles(profiles, deletedIds) {
  const next = new Map(profiles || []);
  for (const id of deletedIds) next.delete(id);
  return next;
}

function mergeKnowledge(baseMarket, importedMarket) {
  const seen = new Set();
  const merged = [];
  for (const item of [...baseMarket, ...importedMarket]) {
    const key = item?.market_id || item?.id || JSON.stringify(item);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
  }
  return merged;
}

export async function loadTownState() {
  if (cachedState && !hasBlobStorage()) return cachedState;
  const baseMarket = await readJson(path.join(dataDir, "market_knowledge.json"), []);
  const importedMarket = await loadBlobKnowledge();
  const blobProjects = await loadBlobJsonRecords(blobResearchProjectPrefix, (item) => item?.project_id);
  const baseResidents = await readJson(path.join(dataDir, "residents.json"), []);
  const baseEvidence = await readJson(path.join(dataDir, "interview_evidence.json"), []);
  const baseImportedUsers = await readJson(path.join(dataDir, "imported_users.json"), []);
  const baseSurveyPopulation = await readJson(path.join(dataDir, "survey_population.json"), []);
  const baseProfiles = await loadResidentProfiles();
  const blobProfiles = await loadBlobJsonRecords(blobResidentProfilePrefix, (item) => item?.respondent_id);
  const blobEvidence = await loadBlobJsonRecords(blobResidentEvidencePrefix, (item) => item?.evidence_id);
  const blobSurveyPopulation = await loadBlobJsonRecords(blobSurveyImportPrefix, (item) => item?.survey_user_id);
  const blobImportedUsers = await loadBlobJsonRecords(blobUserImportPrefix, (item) => item?.imported_user_id);
  const deletionRecords = await loadBlobJsonRecords(blobResidentDeletionPrefix, (item) => item?.respondent_id);
  const deletedIds = deletedResidentIds(deletionRecords);
  const residents = mergeByKey(baseResidents, blobProfiles, (item) => item.respondent_id).filter((item) => !deletedIds.has(item.respondent_id));
  const evidence = mergeByKey(baseEvidence, blobEvidence, (item) => item.evidence_id).filter((item) => !deletedIds.has(item.respondent_id));
  const importedUsers = mergeByKey(baseImportedUsers, blobImportedUsers, (item) => item.imported_user_id).filter((item) => !deletedIds.has(item.respondent_id));
  const surveyPopulation = mergeByKey(baseSurveyPopulation, blobSurveyPopulation, (item) => item.survey_user_id);
  const residentProfiles = removeDeletedResidentsFromProfiles(new Map([...baseProfiles.entries(), ...mapProfiles(blobProfiles).entries()]), deletedIds);
  const baseProjects = await readJson(path.join(dataDir, "research_projects.json"), []);
  const projects = mergeByKey(baseProjects, blobProjects, (item) => item.project_id);
  cachedState = {
    residents,
    evidence,
    market: mergeKnowledge(baseMarket, importedMarket),
    report: await readJson(path.join(dataDir, "raw_import_report.json"), {}),
    researchProjects: applyImportedProjectCounts(projects, importedUsers),
    surveyPopulation,
    surveySummary: await readJson(path.join(dataDir, "survey_summary.json"), {}),
    importedUsers,
    residentProfiles,
    deletedResidentIds: deletedIds,
  };
  return cachedState;
}

async function writeJson(filePath, payload) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(payload, null, 2), "utf-8");
}

export function resetTownStateCache() {
  cachedState = null;
}

function normalize(value) {
  return String(value || "").toLowerCase();
}

function cleanText(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

function asArray(value) {
  return Array.isArray(value) ? value.filter(Boolean) : value ? [value] : [];
}

function clampNumber(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

function normalizeCoverageMode(value) {
  return value === "focused" ? "focused" : "broad";
}

function styleProfile(subjectivityLevel = 50) {
  const level = clampNumber(subjectivityLevel, 0, 100, 50);
  if (level <= 30) {
    return {
      subjectivity_level: level,
      label: "objective",
      instruction:
        "Use a researcher-like voice. Keep the answer evidence-led, concise, and explicit about what comes from interview evidence versus inference.",
    };
  }
  if (level >= 70) {
    return {
      subjectivity_level: level,
      label: "subjective",
      instruction:
        "Use a more human first-person resident voice. Include feelings, hesitation, and lived detail from the interview, while never inventing experiences.",
    };
  }
  return {
    subjectivity_level: level,
    label: "balanced",
    instruction:
      "Balance evidence and first-person realism. Sound like the resident, but keep the answer anchored in cited interview details.",
  };
}

function truncateText(value, limit = 900) {
  const text = cleanText(value);
  return text.length > limit ? `${text.slice(0, limit - 3)}...` : text;
}

function compactArray(value, limit = 8, textLimit = 260) {
  return asArray(value)
    .slice(0, limit)
    .map((item) => {
      if (typeof item === "string") return truncateText(item, textLimit);
      if (item?.quote_display_text || item?.quote || item?.supporting_quote) {
        return {
          evidence_id: item.evidence_id,
          module: item.module,
          citation_label: item.citation_label,
          quote: truncateText(item.quote_display_text || item.quote || item.supporting_quote, textLimit),
        };
      }
      return item;
    });
}

function tokenize(value) {
  const text = normalize(value);
  return [
    ...new Set([
      ...(text.match(/[\u4e00-\u9fff]{2,}/g) || []),
      ...(text.match(/[a-z0-9]{2,}/g) || []),
    ]),
  ].filter((token) => !["the", "and", "for", "with", "that", "this", "what", "why", "how"].includes(token));
}

function scoreDocument(tokens, text, tags = []) {
  const body = normalize(text);
  const tagText = normalize(tags.join(" "));
  let score = 0;
  for (const token of tokens) {
    if (body.includes(token)) score += token.length > 3 ? 3 : 2;
    if (tagText.includes(token)) score += 4;
  }
  return score;
}

export function analyzeQuestion(question) {
  const text = normalize(question);
  const intents = [];
  if (/why|reason|because|cause/.test(text)) intents.push("reasoning");
  if (/buy|purchase|choose|decision|switch|upgrade/.test(text)) intents.push("purchase_decision");
  if (/price|budget|expensive|cheap|pkr|rs\.?|\d{3,}/.test(text)) intents.push("price_budget");
  if (/camera|photo|video|content/.test(text)) intents.push("camera_content");
  if (/battery|charge|charging/.test(text)) intents.push("battery_charging");
  if (/brand|infinix|tecno|samsung|vivo|oppo|iphone|realme|redmi/.test(text)) intents.push("brand_attitude");
  if (/ad|advert|promotion|campaign|launch/.test(text)) intents.push("ads_promotion");
  if (/family|friend|study|work|school|college|routine|life/.test(text)) intents.push("life_context");
  if (/strategy|position|selling point/.test(text)) intents.push("product_strategy");
  if (!intents.length) intents.push("open_question");
  return {
    original_question: question,
    intent_types: intents,
    focus_terms: tokenize(question).slice(0, 12),
  };
}
export function hasDeepSeekKey() {
  return Boolean(process.env.DEEPSEEK_API_KEY);
}

function getHeader(headers, name) {
  if (!headers) return "";
  const lowerName = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === lowerName) return Array.isArray(value) ? value[0] : value;
  }
  return "";
}

export function authStatus(headers = {}) {
  const apiToken = process.env.API_TOKEN || "";
  const bearer = String(getHeader(headers, "authorization") || "").replace(/^Bearer\s+/i, "");
  const apiHeader = String(getHeader(headers, "x-api-token") || "");
  return {
    apiConfigured: Boolean(apiToken),
    apiAuthorized: Boolean(apiToken) && (apiHeader === apiToken || bearer === apiToken),
  };
}

export function requireBrainAuth(headers) {
  return authStatus(headers).apiAuthorized;
}

export function publicResident(resident) {
  return {
    respondent_id: resident.respondent_id,
    display_name: resident.display_name,
    current_phone_raw: resident.current_phone_raw,
    evidence_count: resident.evidence_count,
    profile: resident.profile,
    tags: resident.profile?.tags || resident.tags || [],
    has_empathy_card: Boolean(resident.empathy_card),
    representative_quotes: resident.representative_quotes,
  };
}

export function getResidentProfile(state, respondentId) {
  const detailed = state.residentProfiles.get(respondentId);
  if (detailed) return detailed;
  const resident = state.residents.find((item) => item.respondent_id === respondentId);
  if (!resident) return null;
  return {
    respondent_id: resident.respondent_id,
    display_name: resident.display_name,
    current_phone_raw: resident.current_phone_raw,
    base_profile: resident.profile || {},
    life_context: resident.profile || {},
    mobile_decision_model: resident.psychological_model || {},
    pakistan_context_overlay: [],
    representative_quotes: resident.representative_quotes || [],
    evidence_coverage: resident.evidence_coverage || {},
  };
}

function countBy(items, getter) {
  const counts = new Map();
  for (const item of items) {
    const values = getter(item);
    for (const value of Array.isArray(values) ? values : [values]) {
      if (!value) continue;
      counts.set(value, (counts.get(value) || 0) + 1);
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])) )
    .map(([label, count]) => ({ label, count }));
}

function slugifyId(value, fallback = "project") {
  const slug = String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || `${fallback}-${Date.now()}`;
}

function distributionWithPercent(items, getter, limit = 12) {
  const counts = countBy(items, getter).slice(0, limit);
  const total = items.length || 1;
  return counts.map((item) => ({
    ...item,
    percent: Number((item.count / total).toFixed(3)),
  }));
}

function rebuildSurveySummary(population, sourceFile = "management_import") {
  return {
    source_file: sourceFile,
    source_sheet: "managed_import",
    project_id: "mixed",
    generated_at: new Date().toISOString(),
    survey_user_count: population.length,
    privacy_note: "Name, Mobile Number, and interviewer fields are intentionally excluded.",
    distributions: {
      current_brand: distributionWithPercent(population, (item) => item.current_brand),
      current_price_band: distributionWithPercent(population, (item) => item.current_price_band),
      next_budget_band: distributionWithPercent(population, (item) => item.next_budget_band),
      age_bracket: distributionWithPercent(population, (item) => item.age_bracket),
      gender: distributionWithPercent(population, (item) => item.gender),
      job_state: distributionWithPercent(population, (item) => item.job_state),
      considered_brands: distributionWithPercent(population, (item) => item.considered_brands || []),
      purchase_channels: distributionWithPercent(population, (item) => item.purchase_channels || []),
      purchase_triggers: distributionWithPercent(population, (item) => item.purchase_triggers || []),
      benefit_priorities: distributionWithPercent(population, (item) => item.benefit_priorities || []),
      pain_points: distributionWithPercent(population, (item) => item.pain_points || []),
      top_features_now: distributionWithPercent(population, (item) => item.top_features_now || []),
      segment_tags: distributionWithPercent(population, (item) => item.segment_tags || []),
    },
  };
}

function parseStructuredItems(input = {}) {
  const payload = input.structured_payload || input.structuredPayload;
  if (Array.isArray(payload)) return payload;
  if (payload && typeof payload === "object") return [payload];
  const text = cleanText(input.material_text || input.materialText || "");
  if (!text) return [{}];
  try {
    const parsed = JSON.parse(text);
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    return text
      .split(/\n{2,}/)
      .map((item) => cleanText(item))
      .filter(Boolean)
      .map((item) => ({ material_text: item }));
  }
}

function normalizeList(value) {
  if (Array.isArray(value)) return value.map(cleanText).filter(Boolean);
  if (!value) return [];
  return String(value)
    .split(/[,;|/]/)
    .map(cleanText)
    .filter(Boolean);
}

function inferSurveySegments(record) {
  const text = normalize(
    [
      record.next_budget_band,
      record.price_reaction_30_up,
      ...(record.benefit_priorities || []),
      ...(record.pain_points || []),
      ...(record.top_features_now || []),
    ].join(" "),
  );
  const tags = [];
  if (/price|budget|cheap|expensive|value|pkr|价格|预算/.test(text)) tags.push("price_sensitive");
  if (/camera|photo|video|拍照/.test(text)) tags.push("camera_content");
  if (/battery|charging|charge|快充|电池/.test(text)) tags.push("battery_fast_charge");
  if (/processor|performance|ram|rom|storage|stable|性能|存储/.test(text)) tags.push("performance_storage");
  if (/5g|signal/.test(text)) tags.push("connectivity_5g");
  return tags.length ? tags : ["managed_survey_import"];
}

function normalizeSurveyRecord(raw, input, index) {
  const sourceName = cleanText(input.source_filename || input.sourceFilename || "");
  const displayName = cleanText(input.display_name || input.displayName || "");
  const record = {
    survey_user_id: raw.survey_user_id || `${input.project_id || input.projectId}_survey_${Date.now()}_${index + 1}`,
    project_id: input.project_id || input.projectId,
    source: "management_import",
    submission_id: cleanText(raw.submission_id || raw.submissionId || ""),
    respondent_hash: cleanText(raw.respondent_hash || raw.respondentHash || ""),
    submitted_at: cleanText(raw.submitted_at || raw.submittedAt || new Date().toISOString()),
    decision_role: cleanText(raw.decision_role || raw.decisionRole || ""),
    age: cleanText(raw.age || ""),
    age_bracket: cleanText(raw.age_bracket || raw.ageBracket || ""),
    gender: cleanText(raw.gender || ""),
    education: cleanText(raw.education || ""),
    job_state: cleanText(raw.job_state || raw.jobState || ""),
    household_income: cleanText(raw.household_income || raw.householdIncome || ""),
    current_brand: cleanText(raw.current_brand || raw.currentBrand || raw.brand || ""),
    current_model: cleanText(raw.current_model || raw.currentModel || displayName || sourceName),
    current_price_band: cleanText(raw.current_price_band || raw.currentPriceBand || ""),
    current_phone_age: cleanText(raw.current_phone_age || raw.currentPhoneAge || ""),
    next_budget_band: cleanText(raw.next_budget_band || raw.nextBudgetBand || ""),
    previous_brand: cleanText(raw.previous_brand || raw.previousBrand || ""),
    replacement_frequency: cleanText(raw.replacement_frequency || raw.replacementFrequency || ""),
    considered_brands: normalizeList(raw.considered_brands || raw.consideredBrands),
    purchase_channels: normalizeList(raw.purchase_channels || raw.purchaseChannels),
    purchase_triggers: normalizeList(raw.purchase_triggers || raw.purchaseTriggers),
    benefit_priorities: normalizeList(raw.benefit_priorities || raw.benefitPriorities || raw.top_features_now || raw.topFeaturesNow),
    pain_points: normalizeList(raw.pain_points || raw.painPoints),
    top_features_now: normalizeList(raw.top_features_now || raw.topFeaturesNow),
    nps: cleanText(raw.nps || ""),
    price_reaction_30_up: cleanText(raw.price_reaction_30_up || raw.priceReaction30Up || ""),
    price_reaction_30_down: cleanText(raw.price_reaction_30_down || raw.priceReaction30Down || ""),
    fair_market_price_pkr: cleanText(raw.fair_market_price_pkr || raw.fairMarketPricePkr || ""),
  };
  record.segment_tags = normalizeList(raw.segment_tags || raw.segmentTags);
  if (!record.segment_tags.length) record.segment_tags = inferSurveySegments(record);
  return record;
}

function isPublicImportEnabled() {
  return process.env.PUBLIC_IMPORT_ENABLED !== "false";
}

function hasOpenAIKey() {
  return Boolean(process.env.OPENAI_API_KEY);
}

function normalizeAudioAttachment(value) {
  if (!value || typeof value !== "object") return null;
  const name = cleanText(value.name || value.filename || "interview-audio");
  const type = cleanText(value.type || value.mime_type || "application/octet-stream");
  const size = Number(value.size || 0);
  const dataUrl = String(value.data_url || value.dataUrl || "");
  const base64 = String(value.base64 || "").replace(/\s+/g, "");
  const dataUrlMatch = dataUrl.match(/^data:([^;,]+)?;base64,(.+)$/);
  const payloadBase64 = dataUrlMatch ? dataUrlMatch[2] : base64;
  const mimeType = dataUrlMatch?.[1] || type;
  if (!payloadBase64) return null;
  return {
    name,
    type: mimeType,
    size,
    base64: payloadBase64,
  };
}

function audioExtension(name = "", type = "") {
  const fromName = String(name).toLowerCase().match(/\.([a-z0-9]{2,5})$/)?.[1];
  if (["mp3", "m4a", "wav", "webm", "mp4", "mpeg", "mpga", "oga", "ogg"].includes(fromName)) return fromName;
  if (/mpeg|mp3/.test(type)) return "mp3";
  if (/mp4|m4a/.test(type)) return "m4a";
  if (/wav/.test(type)) return "wav";
  if (/webm/.test(type)) return "webm";
  if (/ogg|oga/.test(type)) return "ogg";
  return "bin";
}

function validateAudioAttachment(audio) {
  if (!audio) return null;
  const allowedTypes = /audio\/(mpeg|mp3|mp4|m4a|wav|x-wav|webm|ogg)|video\/mp4/;
  if (!allowedTypes.test(audio.type || "")) {
    return "Only mp3, m4a, wav, webm, ogg, or mp4 audio files are supported.";
  }
  const approxBytes = audio.size || Math.floor((audio.base64.length * 3) / 4);
  if (approxBytes > 25 * 1024 * 1024) {
    return "Audio file is too large. Please keep each recording under 25MB.";
  }
  return null;
}

async function saveAudioImport(importId, audio) {
  if (!audio || !hasBlobStorage()) return null;
  const { put } = await blobSdk();
  const ext = audioExtension(audio.name, audio.type);
  const pathname = `${blobAudioImportPrefix}${importId}.${ext}`;
  const buffer = Buffer.from(audio.base64, "base64");
  const result = await put(pathname, buffer, {
    access: "public",
    allowOverwrite: false,
    contentType: audio.type || "application/octet-stream",
  });
  return {
    storage: "vercel_blob",
    pathname,
    url: result.url,
    size: buffer.length,
    type: audio.type,
  };
}

async function transcribeAudio(audio) {
  if (!audio) return "";
  const validationError = validateAudioAttachment(audio);
  if (validationError) throw new Error(validationError);
  if (!hasOpenAIKey()) {
    throw new Error("OPENAI_API_KEY is not configured. Add it in Vercel to enable recording transcription.");
  }
  const buffer = Buffer.from(audio.base64, "base64");
  const ext = audioExtension(audio.name, audio.type);
  const form = new FormData();
  form.append("model", process.env.OPENAI_TRANSCRIBE_MODEL || "gpt-4o-transcribe");
  form.append("file", new Blob([buffer], { type: audio.type || "application/octet-stream" }), audio.name || `interview.${ext}`);
  const response = await fetch("https://api.openai.com/v1/audio/transcriptions", {
    method: "POST",
    headers: {
      authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
    },
    body: form,
  });
  if (!response.ok) {
    const err = await response.text();
    throw new Error(`OpenAI transcription error ${response.status}: ${err.slice(0, 300)}`);
  }
  const payload = await response.json();
  return cleanText(payload.text || "");
}

function extractJsonObject(value) {
  const text = String(value || "").trim();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) return null;
    try {
      return JSON.parse(match[0]);
    } catch {
      return null;
    }
  }
}

function fallbackTagsFromText(text, itemInput = {}) {
  const lower = normalize(text);
  const tags = new Set(normalizeList(itemInput.tags || itemInput.user_tags || itemInput.userTags));
  if (/price|budget|cheap|expensive|value|pkr|rs\.?|价格|预算/.test(lower)) tags.add("价格敏感");
  if (/camera|photo|video|自拍|拍照|影像/.test(lower)) tags.add("影像关注");
  if (/battery|charge|charging|电池|快充/.test(lower)) tags.add("续航快充");
  if (/game|gaming|processor|performance|ram|rom|storage|性能|存储/.test(lower)) tags.add("性能存储");
  if (/family|mother|father|brother|sister|wife|孩子|家庭/.test(lower)) tags.add("家庭影响");
  if (/friend|colleague|social|tiktok|instagram|whatsapp|朋友|社交/.test(lower)) tags.add("社交影响");
  if (/shop|market|dealer|offline|online|youtube|review|门店|测评/.test(lower)) tags.add("购前研究");
  return [...tags].slice(0, 12);
}

function emptyAware(value) {
  const text = cleanText(value);
  return text || "访谈未提及";
}

function buildFallbackEmpathyCard({ displayName, currentPhone, materialText, tags }) {
  const quote = truncateText(materialText, 180);
  return {
    snapshot: {
      one_sentence_summary: `${displayName} 是一位需要基于访谈继续补全的深访用户。`,
      classic_quote: quote || "访谈未提及",
      current_phone: currentPhone || "访谈未提及",
      confidence: materialText ? "medium" : "low",
    },
    basic_profile: {
      birth_decade: "访谈未提及",
      growth_place: "访谈未提及",
      family_background: quote || "访谈未提及",
      education: "访谈未提及",
      living_place: "访谈未提及",
      occupation_social_circle: "访谈未提及",
      income: "访谈未提及",
      elder_child_status: "访谈未提及",
      house_car_status: "访谈未提及",
    },
    views: {
      consumption_view: "访谈未提及",
      technology_view: "访谈未提及",
      brand_view: "访谈未提及",
    },
    purchase_journey: {
      learn: "访谈未提及",
      attract: "访谈未提及",
      ask: "访谈未提及",
      buy: "访谈未提及",
      advocate: "访谈未提及",
    },
    decision_mode: {
      dominant: "访谈未提及",
      options: [],
      explanation: "访谈未提及",
    },
    phone_meaning: "访谈未提及",
    concerns: {
      themes: tags,
      needs: [],
      evaluation_factors: [],
    },
    evidence_refs: quote ? [{ claim: "导入访谈素材", evidence: quote }] : [],
  };
}

async function generateImportedUserInsight({ displayName, currentPhone, materialText, itemInput }) {
  if (!hasDeepSeekKey()) {
    throw new Error("DEEPSEEK_API_KEY is not configured. Text generation is required to create user tags and empathy cards.");
  }
  const model = process.env.DEEPSEEK_MODEL || "deepseek-chat";
  const body = {
    model,
    messages: [
      {
        role: "system",
        content: [
          "你是手机用户深访研究员。请从单个用户的录音转写或文字访谈中生成用户标签和用户共情卡。",
          "必须严格基于访谈文本；没有出现的信息填写“访谈未提及”。",
          "输出必须是合法 JSON，不要输出 Markdown，不要解释。",
        ].join("\n"),
      },
      {
        role: "user",
        content: JSON.stringify(
          {
            display_name: displayName,
            current_phone: currentPhone,
            known_fields: itemInput,
            interview_text: truncateText(materialText, 16000),
            output_schema: {
              tags: {
                basic: ["基础标签"],
                lifestyle: ["生活方式标签"],
                purchase_decision: ["购机决策标签"],
                brand_product_attitude: ["品牌/产品态度标签"],
                pain_points: ["痛点标签"],
              },
              profile_patch: {
                life_stage: "",
                occupation_or_role: "",
                city_or_area: "",
                family_context: "",
                future_goal: "",
                phone_usage_scenario: [],
                valued_features: [],
                pain_points: [],
                mentioned_brands: [],
                price_sensitivity: "high/medium/low/unclear",
                trust_sources: [],
              },
              empathy_card: {
                snapshot: {
                  one_sentence_summary: "",
                  classic_quote: "",
                  current_phone: "",
                  confidence: "high/medium/low",
                },
                basic_profile: {
                  birth_decade: "",
                  growth_place: "",
                  family_background: "",
                  education: "",
                  living_place: "",
                  occupation_social_circle: "",
                  income: "",
                  elder_child_status: "",
                  house_car_status: "",
                },
                views: {
                  consumption_view: "",
                  technology_view: "",
                  brand_view: "",
                },
                purchase_journey: {
                  learn: "",
                  attract: "",
                  ask: "",
                  buy: "",
                  advocate: "",
                },
                decision_mode: {
                  dominant: "",
                  options: [],
                  explanation: "",
                },
                phone_meaning: "",
                concerns: {
                  themes: [],
                  needs: [],
                  evaluation_factors: [{ topic: "", need: "", factor: "" }],
                },
                evidence_refs: [{ claim: "", evidence: "" }],
              },
            },
          },
          null,
          2,
        ),
      },
    ],
    temperature: 0.28,
  };
  const response = await fetch("https://api.deepseek.com/v1/chat/completions", {
    method: "POST",
    headers: {
      authorization: `Bearer ${process.env.DEEPSEEK_API_KEY}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const err = await response.text();
    throw new Error(`DeepSeek API error ${response.status}: ${err.slice(0, 300)}`);
  }
  const payload = await response.json();
  const parsed = extractJsonObject(payload.choices?.[0]?.message?.content);
  if (!parsed || typeof parsed !== "object") {
    throw new Error("DeepSeek did not return a valid empathy-card JSON payload.");
  }
  const flatTags = [
    ...normalizeList(parsed.tags?.basic),
    ...normalizeList(parsed.tags?.lifestyle),
    ...normalizeList(parsed.tags?.purchase_decision),
    ...normalizeList(parsed.tags?.brand_product_attitude),
    ...normalizeList(parsed.tags?.pain_points),
  ];
  return {
    tags: {
      basic: normalizeList(parsed.tags?.basic),
      lifestyle: normalizeList(parsed.tags?.lifestyle),
      purchase_decision: normalizeList(parsed.tags?.purchase_decision),
      brand_product_attitude: normalizeList(parsed.tags?.brand_product_attitude),
      pain_points: normalizeList(parsed.tags?.pain_points),
      all: [...new Set(flatTags)].slice(0, 20),
    },
    profile_patch: parsed.profile_patch || {},
    empathy_card:
      parsed.empathy_card ||
      buildFallbackEmpathyCard({ displayName, currentPhone, materialText, tags: [...new Set(flatTags)] }),
  };
}

function expandQuantitativeImportItems(items) {
  return items.flatMap((item) => {
    if (!item || typeof item !== "object") return [item];
    const text = cleanText(item.material_text || item.materialText || "");
    if (!text) return [item];
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) {
        return parsed.map((entry, index) => ({
          ...entry,
          source_filename: item.source_filename || item.sourceFilename,
          display_name: item.display_name || item.displayName || `Survey row ${index + 1}`,
        }));
      }
      if (parsed && typeof parsed === "object") {
        return [{ ...parsed, source_filename: item.source_filename || item.sourceFilename, display_name: item.display_name || item.displayName }];
      }
    } catch {
      // Plain text is valid as a single managed survey record.
    }
    return [item];
  });
}

export function surveySummary(state) {
  return {
    population_count: state.surveyPopulation.length,
    summary: state.surveySummary || {},
    distributions: state.surveySummary?.distributions || {},
    privacy_note:
      state.surveySummary?.privacy_note || "Questionnaire population is exposed as aggregate statistics only.",
  };
}

async function saveOnlineUserImport({ imported, residentProfile, evidence, surveyRecord }) {
  if (!hasBlobStorage()) {
    if (isVercelRuntime()) {
      throw new Error("BLOB_READ_WRITE_TOKEN is not configured. Create and connect a Vercel Blob store to persist imported users online.");
    }
    return { storage: "local_json" };
  }
  await saveBlobJson(`${blobUserImportPrefix}${imported.imported_user_id}.json`, imported);
  if (residentProfile) {
    await saveBlobJson(`${blobResidentProfilePrefix}${residentProfile.respondent_id}.json`, residentProfile);
  }
  if (evidence) {
    await saveBlobJson(`${blobResidentEvidencePrefix}${evidence.evidence_id}.json`, evidence);
  }
  if (surveyRecord) {
    await saveBlobJson(`${blobSurveyImportPrefix}${surveyRecord.survey_user_id}.json`, surveyRecord);
  }
  return { storage: "vercel_blob" };
}

export function researchProjects(state) {
  return state.researchProjects.filter((item) => item.status !== "hidden");
}

export async function createResearchProject(state, input = {}) {
  const projectName = cleanText(input.project_name || input.projectName || input.name);
  if (!projectName) {
    return { status: 400, body: { error: "project_name is required." } };
  }
  const existing = state.researchProjects;
  const baseId = slugifyId(input.project_id || projectName, "research");
  let projectId = baseId;
  let suffix = 2;
  while (existing.find((item) => item.project_id === projectId)) {
    projectId = `${baseId}-${suffix}`;
    suffix += 1;
  }
  const project = {
    project_id: projectId,
    project_name: projectName,
    created_at: new Date().toISOString(),
    description: cleanText(input.description || ""),
    qualitative_user_count: 0,
    quantitative_user_count: 0,
    status: "active",
  };
  const next = [...existing, project];
  if (hasBlobStorage()) {
    await saveBlobJson(`${blobResearchProjectPrefix}${project.project_id}.json`, project);
  } else {
    if (isVercelRuntime()) {
      return {
        status: 428,
        body: {
          error: "BLOB_READ_WRITE_TOKEN is required for online project creation.",
          message: "Create and connect a Vercel Blob store so research projects persist online.",
        },
      };
    }
    await writeJson(path.join(dataDir, "research_projects.json"), removeImportedProjectCounts(next, state.importedUsers));
  }
  state.researchProjects = next;
  return { status: 201, body: project };
}

function normalizeKnowledgeTags(value) {
  const tags = normalizeList(value);
  return [...new Set(["management_knowledge_import", ...tags])];
}

function normalizeKnowledgeAttachments(value) {
  const attachments = Array.isArray(value) ? value : [];
  return attachments
    .filter((item) => item && typeof item === "object")
    .map((item) => ({
      name: cleanText(item.name || item.filename || item.source_filename || ""),
      type: cleanText(item.type || item.mime_type || "application/octet-stream"),
      size: Number(item.size || 0),
      text: truncateText(item.text || item.material_text || "", 12000),
    }))
    .filter((item) => item.name || item.text);
}

async function saveImportedKnowledgeRecord(record) {
  if (hasBlobStorage()) {
    const { put } = await blobSdk();
    const pathname = `${blobKnowledgePrefix}${record.market_id}.json`;
    await put(pathname, JSON.stringify(record, null, 2), {
      access: "public",
      allowOverwrite: false,
    });
    return {
      storage: "vercel_blob",
      pathname,
    };
  }

  if (isVercelRuntime()) {
    throw new Error(
      "BLOB_READ_WRITE_TOKEN is not configured. Create and connect a Vercel Blob store to this project, then redeploy.",
    );
  }

  return {
    storage: "local_json",
    pathname: path.join(dataDir, "market_knowledge.json"),
  };
}

export async function importKnowledgeMaterial(state, input = {}) {
  const title = cleanText(input.title || input.name);
  const text = cleanText(input.text || input.material_text || input.materialText || input.content || "");
  const attachments = normalizeKnowledgeAttachments(input.attachments);
  const attachmentText = attachments.map((item) => item.text).filter(Boolean).join("\n\n");
  const combinedText = cleanText([text, attachmentText].filter(Boolean).join("\n\n"));

  if (!title) {
    return { status: 400, body: { error: "title is required." } };
  }
  if (!combinedText && !attachments.length) {
    return { status: 400, body: { error: "text or attachments are required." } };
  }

  const createdAt = new Date().toISOString();
  const baseId = slugifyId(`${title}-${Date.now()}`, "knowledge");
  const existing = state.market || [];
  let marketId = `MGMT_${baseId}`;
  let suffix = 2;
  while (existing.find((item) => item.market_id === marketId)) {
    marketId = `MGMT_${baseId}-${suffix}`;
    suffix += 1;
  }

  const tags = normalizeKnowledgeTags(input.tags);
  const attachmentSummary = attachments
    .map((item) => `${item.name || "附件"} (${item.type || "unknown"}, ${item.size || 0} bytes)`)
    .join("; ");
  const recordText = combinedText || `附件材料：${attachmentSummary}`;
  const record = {
    market_id: marketId,
    title,
    text: recordText,
    quote_display_text: truncateText(recordText, 1200),
    embedding_text: [title, recordText, tags.join(" "), attachmentSummary].filter(Boolean).join("\n"),
    tags,
    source: "management_knowledge_import",
    attachments: attachments.map((item) => ({
      name: item.name,
      type: item.type,
      size: item.size,
      has_text: Boolean(item.text),
      text_preview: truncateText(item.text, 300),
    })),
    created_at: createdAt,
  };

  const next = [...existing, record];
  const storageResult = await saveImportedKnowledgeRecord(record);
  if (storageResult.storage === "local_json") {
    await writeJson(path.join(dataDir, "market_knowledge.json"), next);
  }
  state.market = next;
  return {
    status: 201,
    body: {
      imported_count: 1,
      market_knowledge_count: next.length,
      storage: storageResult.storage,
      pathname: storageResult.pathname,
      item: record,
    },
  };
}

export async function importUserMaterial(state, input = {}) {
  if (!isPublicImportEnabled()) {
    return { status: 403, body: { error: "Public user import is disabled." } };
  }
  const userType = input.user_type || input.userType;
  const projectId = input.project_id || input.projectId;
  if (!["qualitative", "quantitative"].includes(userType)) {
    return { status: 400, body: { error: "user_type must be qualitative or quantitative." } };
  }
  if (!projectId || !state.researchProjects.find((item) => item.project_id === projectId && item.status !== "hidden")) {
    return { status: 400, body: { error: "A valid project_id is required." } };
  }
  if (isVercelRuntime() && !hasBlobStorage()) {
    return {
      status: 428,
      body: {
        error: "BLOB_READ_WRITE_TOKEN is required for online imports.",
        message: "Create and connect a Vercel Blob store so uploaded interview users persist online.",
      },
    };
  }

  const rawItems = Array.isArray(input.items) && input.items.length ? input.items : parseStructuredItems(input);
  const items = userType === "quantitative" ? expandQuantitativeImportItems(rawItems) : rawItems;
  const importedItems = [];
  let residents = [...state.residents];
  let evidence = [...state.evidence];
  let surveyPopulation = [...state.surveyPopulation];
  let residentProfiles = new Map(state.residentProfiles || []);
  let createdQualitative = 0;
  let createdQuantitative = 0;
  const storageResults = [];

  for (const [index, rawItem] of items.entries()) {
    const itemInput = { ...input, ...(rawItem && typeof rawItem === "object" ? rawItem : {}) };
    const displayName =
      cleanText(itemInput.display_name || itemInput.displayName || itemInput.name) ||
      `${userType === "qualitative" ? "Qualitative" : "Survey"} import ${index + 1}`;
    const sourceFilename = cleanText(itemInput.source_filename || itemInput.sourceFilename || input.source_filename || input.sourceFilename || "");
    const audioAttachment = normalizeAudioAttachment(
      itemInput.audio_attachment || itemInput.audioAttachment || itemInput.audio || input.audio_attachment || input.audioAttachment,
    );
    let transcriptText = "";
    let audioStorage = null;
    if (audioAttachment) {
      try {
        transcriptText = await transcribeAudio(audioAttachment);
      } catch (error) {
        return { status: 428, body: { error: "Audio transcription failed.", message: error.message } };
      }
    }
    const materialText = cleanText(
      [
        itemInput.material_text || itemInput.materialText || input.material_text || input.materialText || "",
        transcriptText ? `录音转写：${transcriptText}` : "",
      ]
        .filter(Boolean)
        .join("\n\n"),
    );
    const imported = {
      imported_user_id: `${projectId}_${userType}_${Date.now()}_${index + 1}`,
      project_id: projectId,
      user_type: userType,
      display_name: displayName,
      source_filename: sourceFilename,
      material_text: truncateText(materialText, 8000),
      transcription_text: transcriptText,
      structured_payload: rawItem && typeof rawItem === "object" ? rawItem : null,
      status: "imported",
      imported_at: new Date().toISOString(),
    };
    if (audioAttachment && hasBlobStorage()) {
      try {
        audioStorage = await saveAudioImport(imported.imported_user_id, audioAttachment);
        imported.audio_import = audioStorage;
      } catch (error) {
        return { status: 500, body: { error: "Audio storage failed.", message: error.message } };
      }
    }

    if (userType === "qualitative") {
      let generated;
      try {
        generated = await generateImportedUserInsight({
          displayName,
          currentPhone: cleanText(itemInput.current_phone_raw || itemInput.currentPhone || itemInput.current_model || itemInput.currentModel || ""),
          materialText,
          itemInput,
        });
      } catch (error) {
        return { status: 428, body: { error: "User empathy card generation failed.", message: error.message } };
      }
      const respondentId = slugifyId(`${projectId}-${displayName}-${Date.now()}-${index + 1}`, "imported-agent");
      const evidenceId = `IMP_${respondentId.toUpperCase().replace(/[^A-Z0-9]+/g, "_")}_0001`;
      const profilePatch = generated.profile_patch || {};
      const generatedTags = generated.tags || {};
      const fallbackTags = fallbackTagsFromText(materialText, itemInput);
      const allTags = [...new Set([...(generatedTags.all || []), ...fallbackTags])].slice(0, 20);
      const profile = {
        respondent_id: respondentId,
        display_name: displayName,
        current_phone_raw: cleanText(itemInput.current_phone_raw || itemInput.currentPhone || itemInput.current_model || itemInput.currentModel || ""),
        source: "management_import",
        profile: {
          source: "management_import",
          life_stage: cleanText(itemInput.life_stage || itemInput.lifeStage || profilePatch.life_stage || ""),
          occupation_or_role: cleanText(itemInput.occupation_or_role || itemInput.occupationOrRole || profilePatch.occupation_or_role || ""),
          city_or_area: cleanText(itemInput.city_or_area || itemInput.cityOrArea || profilePatch.city_or_area || ""),
          family_context: truncateText(profilePatch.family_context || materialText, 700),
          future_goal: cleanText(profilePatch.future_goal || ""),
          phone_usage_scenario: normalizeList(itemInput.phone_usage_scenario || itemInput.phoneUsageScenario || profilePatch.phone_usage_scenario),
          valued_features: normalizeList(itemInput.valued_features || itemInput.valuedFeatures || profilePatch.valued_features),
          pain_points: normalizeList(itemInput.pain_points || itemInput.painPoints || profilePatch.pain_points),
          mentioned_brands: normalizeList(itemInput.mentioned_brands || itemInput.mentionedBrands || profilePatch.mentioned_brands),
          price_sensitivity: cleanText(itemInput.price_sensitivity || itemInput.priceSensitivity || profilePatch.price_sensitivity || "unclear"),
          tags: allTags,
          tag_groups: generatedTags,
        },
        evidence_count: 1,
        representative_quotes: [
          {
            evidence_id: evidenceId,
            quote_display_text: truncateText(materialText || "Imported qualitative material.", 420),
          },
        ],
        evidence_coverage: {
          management_import: 1,
        },
        empathy_card: generated.empathy_card || buildFallbackEmpathyCard({ displayName, currentPhone: "", materialText, tags: allTags }),
      };
      const detailedProfile = {
        ...profile,
        base_profile: profile.profile,
        life_context: {
          daily_routine: truncateText(materialText, 1000),
          phone_usage_scenario: profile.profile.phone_usage_scenario,
          income_budget_signal: profile.profile.price_sensitivity,
        },
        mobile_decision_model: {
          valued_features: profile.profile.valued_features,
          pain_points: profile.profile.pain_points,
          mentioned_brands: profile.profile.mentioned_brands,
          price_sensitivity: profile.profile.price_sensitivity,
          trust_sources: normalizeList(itemInput.trust_sources || itemInput.trustSources || profilePatch.trust_sources),
          motivations: [truncateText(generated.empathy_card?.phone_meaning || materialText, 700)].filter(Boolean),
          do_not_infer_beyond: "This imported agent only knows the uploaded qualitative material; do not invent missing life details.",
        },
        pakistan_context_overlay: [],
        empathy_card: profile.empathy_card,
      };
      residents.push(profile);
      residentProfiles.set(respondentId, detailedProfile);
      const evidenceRecord = {
        evidence_id: evidenceId,
        respondent_id: respondentId,
        display_name: displayName,
        interview_module: "management import",
        question_text_raw: "Imported qualitative material",
        answer_text_raw: materialText,
        answer_text_clean: materialText,
        quote_display_text: truncateText(materialText, 700),
        evidence_strength: materialText ? "medium" : "weak",
        confidence_score: materialText ? 0.55 : 0.25,
        tags: ["management_import", projectId, ...allTags],
        citation_label: `${displayName} / management import`,
        embedding_text: [displayName, materialText, projectId, allTags.join(" ")].join(" | "),
      };
      evidence.push(evidenceRecord);
      imported.processed_as = "qualitative_agent";
      imported.respondent_id = respondentId;
      imported.evidence_id = evidenceId;
      imported.generated_tags = allTags;
      imported.has_empathy_card = true;
      try {
        const storageResult = await saveOnlineUserImport({ imported, residentProfile: detailedProfile, evidence: evidenceRecord });
        storageResults.push(storageResult);
        if (storageResult.storage === "local_json") {
          await writeJson(path.join(residentProfileDir, `${respondentId}.json`), detailedProfile);
        }
      } catch (error) {
        return { status: 500, body: { error: "Imported user storage failed.", message: error.message } };
      }
      createdQualitative += 1;
    } else {
      const record = normalizeSurveyRecord(rawItem && typeof rawItem === "object" ? rawItem : {}, itemInput, index);
      surveyPopulation.push(record);
      imported.processed_as = "survey_population_record";
      imported.survey_user_id = record.survey_user_id;
      try {
        const storageResult = await saveOnlineUserImport({ imported, surveyRecord: record });
        storageResults.push(storageResult);
      } catch (error) {
        return { status: 500, body: { error: "Imported survey storage failed.", message: error.message } };
      }
      createdQuantitative += 1;
    }
    importedItems.push(imported);
  }

  const importedUsers = [...state.importedUsers, ...importedItems];
  const projects = state.researchProjects.map((project) => {
    if (project.project_id !== projectId) return project;
    return {
      ...project,
      qualitative_user_count: Number(project.qualitative_user_count || 0) + createdQualitative,
      quantitative_user_count: Number(project.quantitative_user_count || 0) + createdQuantitative,
    };
  });
  const surveySummaryNext = rebuildSurveySummary(surveyPopulation, "management_import");

  if (!hasBlobStorage()) {
    await writeJson(path.join(dataDir, "imported_users.json"), importedUsers);
    await writeJson(path.join(dataDir, "residents.json"), residents);
    await writeJson(path.join(dataDir, "interview_evidence.json"), evidence);
    await writeJson(path.join(dataDir, "survey_population.json"), surveyPopulation);
    await writeJson(path.join(dataDir, "survey_summary.json"), surveySummaryNext);
  }
  state.importedUsers = importedUsers;
  state.researchProjects = projects;
  state.residents = residents;
  state.evidence = evidence;
  state.surveyPopulation = surveyPopulation;
  state.surveySummary = surveySummaryNext;
  state.residentProfiles = hasBlobStorage() ? residentProfiles : await loadResidentProfiles();
  return {
    status: 201,
    body: {
      imported_count: importedItems.length,
      qualitative_agents_created: createdQualitative,
      survey_records_created: createdQuantitative,
      imported_items: importedItems,
      storage: hasBlobStorage() ? "vercel_blob" : "local_json",
      storage_results: storageResults,
    },
  };
}

export async function deleteResidentFromKnowledge(state, respondentId, input = {}) {
  const id = cleanText(respondentId || input.respondent_id || input.resident_id);
  const confirmation = cleanText(input.confirmation || input.confirm || "");
  if (!id) {
    return { status: 400, body: { error: "respondent_id is required." } };
  }
  if (confirmation !== "确认删除") {
    return { status: 400, body: { error: "confirmation must be 确认删除." } };
  }

  const resident = state.residents.find((item) => item.respondent_id === id);
  if (!resident) {
    return { status: 404, body: { error: "Resident not found." } };
  }

  const importedUser = (state.importedUsers || []).find((item) => item.respondent_id === id);
  const deletion = {
    respondent_id: id,
    display_name: resident.display_name || id,
    imported_user_id: importedUser?.imported_user_id || "",
    evidence_id: importedUser?.evidence_id || "",
    deleted_at: new Date().toISOString(),
    deletion_type: "resident_knowledge_base",
  };

  if (hasBlobStorage()) {
    await saveBlobJson(`${blobResidentDeletionPrefix}${id}.json`, deletion, true);
    await deleteBlobPaths([
      importedUser?.imported_user_id ? `${blobUserImportPrefix}${importedUser.imported_user_id}.json` : "",
      `${blobResidentProfilePrefix}${id}.json`,
      importedUser?.evidence_id ? `${blobResidentEvidencePrefix}${importedUser.evidence_id}.json` : "",
    ]);
  } else {
    if (isVercelRuntime()) {
      return {
        status: 428,
        body: {
          error: "BLOB_READ_WRITE_TOKEN is required for online deletion.",
          message: "Create and connect a Vercel Blob store so deleted users stay removed online.",
        },
      };
    }
    await writeJson(path.join(dataDir, "residents.json"), state.residents.filter((item) => item.respondent_id !== id));
    await writeJson(path.join(dataDir, "interview_evidence.json"), state.evidence.filter((item) => item.respondent_id !== id));
    await writeJson(path.join(dataDir, "imported_users.json"), state.importedUsers.filter((item) => item.respondent_id !== id));
    try {
      await fs.unlink(path.join(residentProfileDir, `${id}.json`));
    } catch {
      // The resident may only exist in the summary file.
    }
  }

  state.residents = state.residents.filter((item) => item.respondent_id !== id);
  state.evidence = state.evidence.filter((item) => item.respondent_id !== id);
  state.importedUsers = state.importedUsers.filter((item) => item.respondent_id !== id);
  state.residentProfiles.delete(id);
  state.deletedResidentIds = new Set([...(state.deletedResidentIds || []), id]);

  if (importedUser?.project_id) {
    state.researchProjects = state.researchProjects.map((project) => {
      if (project.project_id !== importedUser.project_id) return project;
      return {
        ...project,
        qualitative_user_count:
          importedUser.user_type === "qualitative" ? Math.max(0, Number(project.qualitative_user_count || 0) - 1) : Number(project.qualitative_user_count || 0),
        quantitative_user_count:
          importedUser.user_type === "quantitative" ? Math.max(0, Number(project.quantitative_user_count || 0) - 1) : Number(project.quantitative_user_count || 0),
      };
    });
  }

  return {
    status: 200,
    body: {
      deleted: true,
      respondent_id: id,
      display_name: resident.display_name || id,
      remaining_residents: state.residents.length,
      storage: hasBlobStorage() ? "vercel_blob" : "local_json",
    },
  };
}

export function townOverview(state) {
  const residents = state.residents;
  const validEvidence = state.evidence.filter((item) => !item.is_empty_or_invalid);
  const priceSensitive = residents.filter((item) => item.profile?.price_sensitivity === "high").length;
  const activeProjects = state.researchProjects.filter((item) => item.status !== "hidden");
  const qualitativeTotal = activeProjects.reduce((sum, item) => sum + Number(item.qualitative_user_count || 0), 0);
  const quantitativeTotal = activeProjects.reduce((sum, item) => sum + Number(item.quantitative_user_count || 0), 0);
  return {
    resident_count: residents.length,
    deep_resident_count: residents.length,
    survey_population_count: state.surveyPopulation.length,
    research_project_count: activeProjects.length,
    current_research_rounds: activeProjects.map((item) => item.project_name || item.project_id),
    research_projects: activeProjects,
    material_totals: {
      qualitative: qualitativeTotal || residents.length,
      quantitative: quantitativeTotal || state.surveyPopulation.length,
    },
    evidence_count: state.evidence.length,
    valid_evidence_count: validEvidence.length,
    market_knowledge_count: state.market.length,
    survey_distributions: state.surveySummary?.distributions || {},
    phone_brand_distribution: countBy(residents, (item) => {
      const phone = normalize(item.current_phone_raw);
      if (phone.includes("samsung") || phone.includes("galaxy") || phone.includes("glaxy")) return "Samsung";
      if (phone.includes("vivo")) return "vivo";
      if (phone.includes("infinix") || phone.includes("hot")) return "Infinix";
      return item.current_phone_raw || "Unknown";
    }),
    identity_distribution: countBy(residents, (item) => item.profile?.occupation_or_role || item.profile?.life_stage || "Unknown"),
    price_sensitivity: {
      high: priceSensitive,
      unclear_or_low: Math.max(0, residents.length - priceSensitive),
    },
    top_usage_scenarios: countBy(residents, (item) => item.profile?.phone_usage_scenario || []).slice(0, 8),
    top_valued_features: countBy(residents, (item) => item.profile?.valued_features || []).slice(0, 8),
    commonalities: [
      "Residents judge phones through daily use, study or work, family communication, social life, photos, content, and practical reliability.",
      "Price and concrete functional value need to be judged together; specs, brand, and lived use all matter.",
      "Pakistan purchasing power, channel trust, seasonal timing, and price pressure shape final decisions.",
    ],
    differences: [
      "Students and young workers are more affected by budget, study goals, and future plans.",
      "Content, photography, and social users care more about camera, display, design, and storage.",
      "Work and sales-related users care more about stability, battery, calls, customer communication, and durability.",
    ],
  };
}

function searchEvidence(state, { question = "", respondentId = "", limit = 8 }) {
  const tokens = analyzeQuestion(question).focus_terms;
  const pool = state.evidence.filter((item) => {
    if (item.is_empty_or_invalid) return false;
    if (respondentId && item.respondent_id !== respondentId) return false;
    return true;
  });
  const scored = pool
    .map((item) => {
      const fields = [
        item.interview_module,
        item.question_text_raw,
        item.answer_text_clean,
        item.embedding_text,
        asArray(item.tags).join(" "),
        asArray(item.keywords_en).join(" "),
        asArray(item.keywords_cn).join(" "),
      ].join("\n");
      const strength = item.evidence_strength === "strong" ? 1.5 : item.evidence_strength === "medium" ? 1 : 0.4;
      return { item, score: scoreDocument(tokens, fields, item.tags || []) + strength };
    })
    .sort((a, b) => b.score - a.score || Number(b.item.confidence_score || 0) - Number(a.item.confidence_score || 0));
  const relevant = scored.filter((entry) => entry.score > 1.5).slice(0, limit);
  return (relevant.length ? relevant : scored.slice(0, Math.min(3, limit))).map((entry) => entry.item);
}

function evidenceDimension(item) {
  const text = normalize(
    [
      item.interview_module,
      item.question_text_raw,
      item.answer_text_clean,
      asArray(item.tags).join(" "),
      asArray(item.keywords_en).join(" "),
      asArray(item.keywords_cn).join(" "),
    ].join(" "),
  );
  if (/family|friend|social|college|school|university|study|job|work|routine|daily|life|home/.test(text)) {
    return "life_family_work_social";
  }
  if (/app|instagram|whatsapp|tiktok|youtube|netflix|game|drama|music|content|photo|video/.test(text)) {
    return "apps_content_usage";
  }
  if (/buy|purchase|journey|shop|channel|review|exchange|warranty|resale|trust|recommend/.test(text)) {
    return "purchase_journey_channel_trust";
  }
  if (/brand|infinix|tecno|samsung|vivo|oppo|iphone|realme|redmi|xiaomi|apple/.test(text)) {
    return "brand_attitude";
  }
  if (/price|budget|pkr|rs\.?|expensive|cheap|pay|income|cost|value/.test(text)) {
    return "price_budget_value";
  }
  if (/camera|battery|charge|display|design|processor|performance|storage|ram|rom|5g|water|fingerprint|feature/.test(text)) {
    return "features_product_experience";
  }
  if (/ad|advert|promotion|campaign|poster|influencer|marketing|launch/.test(text)) {
    return "advertising_promotion";
  }
  return "other_interview_detail";
}

function addUniqueEvidence(target, item, reason) {
  if (!item?.evidence_id) return;
  if (target.find((entry) => entry.item.evidence_id === item.evidence_id)) return;
  target.push({ item, reason });
}

function evidenceScore(tokens, item) {
  const fields = [
    item.interview_module,
    item.question_text_raw,
    item.answer_text_clean,
    item.embedding_text,
    asArray(item.tags).join(" "),
    asArray(item.keywords_en).join(" "),
    asArray(item.keywords_cn).join(" "),
  ].join("\n");
  const strength = item.evidence_strength === "strong" ? 1.5 : item.evidence_strength === "medium" ? 1 : 0.4;
  return scoreDocument(tokens, fields, item.tags || []) + strength + Number(item.confidence_score || 0) * 0.2;
}

function buildResidentMemoryPack(profile) {
  const base = profile.base_profile || profile.profile || {};
  const life = profile.life_context || profile.profile || {};
  const decision = profile.mobile_decision_model || profile.psychological_model || {};
  return {
    identity_background: {
      display_name: cleanText(profile.display_name),
      current_phone: profile.current_phone_raw,
      life_stage: base.life_stage,
      occupation_or_role: base.occupation_or_role,
      city_or_area: base.city_or_area,
      family_context: truncateText(base.family_context, 900),
      future_goal: truncateText(base.future_goal, 900),
    },
    daily_life_and_social_world: {
      daily_routine: truncateText(life.daily_routine, 1200),
      social_context: compactArray(life.social_context, 12, 160),
      phone_usage_scenario: compactArray(life.phone_usage_scenario, 14, 160),
      income_budget_signal: life.income_budget_signal,
    },
    mobile_decision_world: {
      valued_features: compactArray(decision.valued_features, 14, 120),
      pain_points: compactArray(decision.pain_points, 14, 120),
      mentioned_brands: compactArray(decision.mentioned_brands, 16, 120),
      price_sensitivity: decision.price_sensitivity,
      trust_sources: compactArray(decision.trust_sources, 12, 120),
      motivations: compactArray(decision.motivations, 12, 360),
      tradeoff_logic: truncateText(decision.tradeoff_logic, 900),
      risk_aversion: truncateText(decision.risk_aversion, 600),
      do_not_infer_beyond: truncateText(decision.do_not_infer_beyond || base.do_not_infer_beyond, 600),
    },
    representative_quotes: compactArray(profile.representative_quotes, 8, 420),
    evidence_coverage: profile.evidence_coverage || {},
    evidence_boundary: profile.evidence_boundary || {},
  };
}

function searchEvidenceFullCoverage(state, { profile, question = "", respondentId = "", coverageMode = "broad" }) {
  const mode = normalizeCoverageMode(coverageMode);
  const tokens = analyzeQuestion(question).focus_terms;
  const pool = state.evidence.filter((item) => {
    if (item.is_empty_or_invalid) return false;
    if (respondentId && item.respondent_id !== respondentId) return false;
    if (!cleanText(item.answer_text_clean)) return false;
    return true;
  });
  const scored = pool
    .map((item) => ({
      item,
      score: evidenceScore(tokens, item),
      dimension: evidenceDimension(item),
    }))
    .sort((a, b) => b.score - a.score || Number(b.item.confidence_score || 0) - Number(a.item.confidence_score || 0));

  const selected = [];
  const directLimit = mode === "broad" ? 8 : 7;
  for (const entry of scored.filter((entry) => entry.score > 1.5).slice(0, directLimit)) {
    addUniqueEvidence(selected, entry.item, "direct_question_match");
  }
  if (!selected.length) {
    for (const entry of scored.slice(0, mode === "broad" ? 5 : 3)) addUniqueEvidence(selected, entry.item, "best_available_match");
  }

  const representativeIds = new Set(
    compactArray(profile.representative_quotes, 10)
      .map((item) => item?.evidence_id)
      .filter(Boolean),
  );
  for (const item of pool.filter((item) => representativeIds.has(item.evidence_id)).slice(0, mode === "broad" ? 5 : 3)) {
    addUniqueEvidence(selected, item, "resident_representative_quote");
  }

  const dimensions = [...new Set(scored.map((entry) => entry.dimension))];
  const dimensionLimit = mode === "broad" ? dimensions.length : Math.min(4, dimensions.length);
  for (const dimension of dimensions.slice(0, dimensionLimit)) {
    const best = scored.find((entry) => entry.dimension === dimension);
    if (best) addUniqueEvidence(selected, best.item, `dimension_${dimension}`);
  }

  for (const entry of scored.filter((entry) => entry.item.evidence_strength === "strong").slice(0, mode === "broad" ? 6 : 3)) {
    addUniqueEvidence(selected, entry.item, "strong_interview_evidence");
  }

  const maxItems = mode === "broad" ? 20 : 11;
  return {
    items: selected.slice(0, maxItems).map((entry) => entry.item),
    diagnostics: selected.slice(0, maxItems).map((entry) => ({
      evidence_id: entry.item.evidence_id,
      module: entry.item.interview_module,
      dimension: evidenceDimension(entry.item),
      reason: entry.reason,
    })),
  };
}

function searchMarket(state, question, limit = 4) {
  const tokens = analyzeQuestion(question).focus_terms;
  return state.market
    .map((item) => ({
      item,
      score: scoreDocument(tokens, `${item.title}\n${item.text}\n${item.embedding_text}`, item.tags || []),
    }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => entry.item);
}

function summarizeDistribution(items = [], limit = 5) {
  return items
    .slice(0, limit)
    .map((item) => `${item.label}: ${item.count}`)
    .join(" / ");
}

function surveyPopulationContext(state, question) {
  const distributions = state.surveySummary?.distributions || {};
  const text = normalize(question);
  const blocks = [];
  if (/brand|infinix|tecno|samsung|vivo|oppo|iphone|realme|redmi|xiaomi|品牌/.test(text)) {
    blocks.push(["Current brand", distributions.current_brand]);
    blocks.push(["Considered brands", distributions.considered_brands]);
  }
  if (/price|budget|pkr|rs\.?|\d{3,}|expensive|cheap|价格|预算|涨价|便宜/.test(text)) {
    blocks.push(["Current price band", distributions.current_price_band]);
    blocks.push(["Next budget band", distributions.next_budget_band]);
  }
  if (/camera|battery|charge|charging|performance|ram|rom|5g|display|feature|功能|卖点|电池|快充|拍照|性能/.test(text)) {
    blocks.push(["Benefit priorities", distributions.benefit_priorities]);
    blocks.push(["Top features now", distributions.top_features_now]);
    blocks.push(["Pain points", distributions.pain_points]);
  }
  if (/ad|advert|promotion|channel|review|kol|influencer|family|friend|渠道|广告|测评|朋友|家人/.test(text)) {
    blocks.push(["Purchase channels", distributions.purchase_channels]);
  }
  if (!blocks.length) {
    blocks.push(["Segments", distributions.segment_tags]);
    blocks.push(["Benefit priorities", distributions.benefit_priorities]);
    blocks.push(["Next budget band", distributions.next_budget_band]);
  }

  const seen = new Set();
  const highlights = blocks
    .filter(([label]) => {
      if (seen.has(label)) return false;
      seen.add(label);
      return true;
    })
    .map(([label, items]) => {
      const summary = summarizeDistribution(items, 5);
      return summary ? `${label}: ${summary}` : "";
    })
    .filter(Boolean)
    .slice(0, 4);

  return {
    population_count: state.surveyPopulation.length,
    project_id: state.surveySummary?.project_id || "",
    evidence_level: "survey_only_aggregate",
    rule: "Use this as quantitative background only; do not create first-person stories for questionnaire respondents.",
    highlights,
  };
}

function residentComparison(state, question, respondentId = "", limit = 5) {
  const tokens = analyzeQuestion(question).focus_terms;
  return state.residents
    .filter((resident) => !respondentId || resident.respondent_id === respondentId)
    .map((resident) => {
      const profile = resident.profile || {};
      const text = [
        resident.display_name,
        resident.current_phone_raw,
        profile.life_stage,
        profile.occupation_or_role,
        profile.city_or_area,
        profile.family_context,
        profile.future_goal,
        asArray(profile.phone_usage_scenario).join(" "),
        asArray(profile.valued_features).join(" "),
        asArray(profile.pain_points).join(" "),
        asArray(profile.mentioned_brands).join(" "),
        profile.price_sensitivity,
      ].join("\n");
      return {
        resident,
        score: scoreDocument(tokens, text, [
          ...asArray(profile.phone_usage_scenario),
          ...asArray(profile.valued_features),
          ...asArray(profile.pain_points),
        ]),
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => ({
      respondent_id: entry.resident.respondent_id,
      display_name: cleanText(entry.resident.display_name),
      current_phone_raw: entry.resident.current_phone_raw,
      profile: entry.resident.profile,
      match_score: entry.score,
    }));
}

function flattenOverlayRefs(profile, limit = 6) {
  const refs = [];
  for (const overlay of profile?.pakistan_context_overlay || []) {
    for (const ref of overlay.market_refs || []) {
      if (!refs.find((item) => item.market_id === ref.market_id)) {
        refs.push({ ...ref, dimension: overlay.dimension, reason: overlay.reason });
      }
    }
  }
  return refs.slice(0, limit);
}

function selectedPakistanContext(profile, marketMatches) {
  const overlayRefs = flattenOverlayRefs(profile, 6);
  const merged = [...overlayRefs];
  for (const item of marketMatches) {
    if (!merged.find((ref) => ref.market_id === item.market_id)) {
      merged.push({
        market_id: item.market_id,
        citation_label: item.citation_label,
        quote_display_text: item.quote_display_text || item.text,
        dimension: "question_match",
        reason: "Matched directly from the user question.",
      });
    }
  }
  return merged.slice(0, 8);
}

function buildResidentSelfContext(profile) {
  return {
    identity: [
      profile.base_profile?.occupation_or_role,
      profile.base_profile?.city_or_area,
      profile.current_phone_raw,
    ]
      .filter(Boolean)
      .join(" / "),
    daily_life: profile.life_context?.daily_routine || profile.base_profile?.family_context || "",
    usage_scenarios: asArray(profile.life_context?.phone_usage_scenario || profile.base_profile?.phone_usage_scenario),
    decision_priorities: asArray(profile.mobile_decision_model?.valued_features || profile.base_profile?.valued_features),
    trust_sources: asArray(profile.mobile_decision_model?.trust_sources || profile.base_profile?.trust_sources),
    price_sensitivity: profile.mobile_decision_model?.price_sensitivity || profile.base_profile?.price_sensitivity || "unclear",
  };
}

function supportingBasis(profile, evidence, pakistanContext) {
  const basis = [];
  const self = buildResidentSelfContext(profile);
  if (self.identity) basis.push(`Resident profile: ${self.identity}`);
  if (self.decision_priorities?.length) basis.push(`Decision priorities: ${self.decision_priorities.slice(0, 4).join(" / ")}`);
  if (self.price_sensitivity === "high") basis.push("Profile indicates high price sensitivity.");
  if (pakistanContext[0]?.quote_display_text) basis.push(`Market context: ${truncateText(pakistanContext[0].quote_display_text, 140)}`);
  if (evidence[0]?.answer_text_clean) basis.push(`Interview evidence: ${truncateText(evidence[0].answer_text_clean, 140)}`);
  return basis.slice(0, 4);
}

function inferDecision(answer) {
  const text = normalize(answer);
  if (/not buy|too expensive|reject|refuse|no\b/.test(text)) return "not_buy";
  if (/hesitat|conditional|maybe|depends|budget|worth|value|if\b/.test(text)) return "conditional";
  if (/will buy|would buy|accept|yes\b/.test(text)) return "buy";
  return "conditional";
}

function confidenceLabel(score) {
  if (score >= 0.75) return "high";
  if (score >= 0.5) return "medium";
  return "low";
}

function relevanceScore(questionAnalysis, evidence, pakistanContext, answer) {
  const answerTokens = tokenize(answer);
  const focus = new Set(questionAnalysis.focus_terms);
  const overlap = answerTokens.filter((token) => focus.has(token)).length;
  const evidenceBoost = evidence.length ? 0.18 : 0;
  const contextBoost = pakistanContext.length ? 0.12 : 0;
  const score = Math.min(0.95, 0.45 + overlap * 0.04 + evidenceBoost + contextBoost);
  return Number(score.toFixed(2));
}

function makeModelRequiredPayload(residentId = "") {
  return {
    resident_id: residentId,
    answer_title: "大模型 API key required",
    answer: "用户小镇已启动，但大模型 API Key 尚未配置。请在环境变量中配置模型 Key 后重新部署或重启。",
    decision: "cannot_judge",
    relevance_score: 0,
    confidence_label: "low",
    supporting_basis: [
      "服务端没有检测到可用的大模型 API Key。",
      "请把 API Key 放在环境变量中，不要写入前端代码或公开文件。",
    ],
    model_required: true,
  };
}

async function callDeepSeek({
  profile,
  question,
  externalContext,
  questionAnalysis,
  evidence,
  pakistanContext,
  agentMatches,
  outputLanguage,
  coverageMode,
  subjectivityLevel,
  residentMemoryPack,
}) {
  if (!process.env.DEEPSEEK_API_KEY) return null;
  const model = process.env.DEEPSEEK_MODEL || "deepseek-chat";
  const mode = normalizeCoverageMode(coverageMode);
  const style = styleProfile(subjectivityLevel);
  const systemPrompt = [
    "You are simulating one real Pakistan mobile-phone interview respondent.",
    "Answer as this resident using the full interview memory, not just a compressed persona.",
    "First identify which interview dimensions the user question touches: life, family, study/work, social world, entertainment/apps, purchase journey, brands, price, features, ads, channels, scenes, and concerns.",
    mode === "broad"
      ? "Coverage mode is broad: when the question is open-ended, cover multiple relevant interview dimensions and concrete details instead of reducing the answer to a purchase conclusion."
      : "Coverage mode is focused: answer the exact question first, then add only the most relevant supporting dimensions.",
    style.instruction,
    "Reduce repetition: every answer must use resident-specific details, quotes, or concrete experiences from the provided evidence.",
    "Keep fact boundaries: separate what the interview directly says, what is profile-based inference, and what is Pakistan market context. Never invent personal experiences not present in evidence.",
    "Default to Chinese unless output_language is en. Do not expose hidden chain-of-thought; provide the final answer directly.",
  ].join(" ");
  const evidenceText = evidence
    .slice(0, mode === "broad" ? 20 : 11)
    .map(
      (item) =>
        `- ${item.citation_label || item.evidence_id} | module=${item.interview_module || "unknown"} | dimension=${evidenceDimension(item)}\nQ=${truncateText(item.question_text_raw, 260)}\nA=${truncateText(item.answer_text_clean, mode === "broad" ? 900 : 650)}`,
    )
    .join("\n");
  const contextText = pakistanContext
    .slice(0, 8)
    .map((item) => `- ${item.dimension} / ${item.citation_label}: ${truncateText(item.quote_display_text, 550)}`)
    .join("\n");
  const agentsText = agentMatches
    .slice(0, 5)
    .map((item) => `- ${item.display_name}: ${JSON.stringify(item.profile || {})}`)
    .join("\n");
  const body = {
    model,
    messages: [
      {
        role: "system",
        content: systemPrompt,
      },
      {
        role: "user",
        content: JSON.stringify(
          {
            user_question: question,
            external_context: externalContext || "",
            output_language: outputLanguage || "zh",
            coverage_mode: mode,
            style_profile: style,
            resident_memory_pack: residentMemoryPack || buildResidentMemoryPack(profile),
            question_analysis: questionAnalysis,
            interview_evidence: evidenceText || "(none)",
            pakistan_context: contextText || "(none)",
            comparable_residents: agentsText || "(none)",
            output_contract: {
              answer_title: "One short conclusion as the first line.",
              answer:
                "Then answer directly. In broad mode, include several relevant facets of the interview. Mention direct evidence, profile inference, and market context naturally when useful.",
              decision: "buy / not buy / hesitant / conditional / cannot judge when purchase intent is relevant",
              supporting_basis: "2-4 short evidence anchors, without fabricating facts.",
            },
          },
          null,
          2,
        ),
      },
    ],
    temperature: style.subjectivity_level >= 70 ? 0.62 : style.subjectivity_level <= 30 ? 0.32 : 0.45,
  };
  const response = await fetch("https://api.deepseek.com/v1/chat/completions", {
    method: "POST",
    headers: {
      authorization: `Bearer ${process.env.DEEPSEEK_API_KEY}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const err = await response.text();
    throw new Error(`DeepSeek API error ${response.status}: ${err.slice(0, 300)}`);
  }
  const payload = await response.json();
  return payload.choices?.[0]?.message?.content?.trim() || "";
}

function makeAnswerTitle(answer) {
  const firstLine = String(answer || "").split(/\n+/).find(Boolean) || "Resident answer";
  return firstLine.length > 42 ? `${firstLine.slice(0, 41)}...` : firstLine;
}

export async function residentBrain({
  state,
  respondentId,
  question,
  context = "",
  outputLanguage = "zh",
  coverageMode = "broad",
  subjectivityLevel = 50,
  debug = false,
}) {
  const profile = getResidentProfile(state, respondentId);
  if (!profile) return { status: 404, body: { error: "Resident not found." } };
  if (!hasDeepSeekKey()) {
    return { status: 428, body: makeModelRequiredPayload(respondentId) };
  }
  const mode = normalizeCoverageMode(coverageMode);
  const style = styleProfile(subjectivityLevel);
  const questionAnalysis = analyzeQuestion(question);
  const residentMemoryPack = buildResidentMemoryPack(profile);
  const evidenceResult = searchEvidenceFullCoverage(state, { profile, question, respondentId, coverageMode: mode });
  const evidence = evidenceResult.items;
  const marketMatches = searchMarket(state, question, 4);
  const pakistanContext = selectedPakistanContext(profile, marketMatches);
  const agentMatches = residentComparison(state, question, "", 5);
  const answer = await callDeepSeek({
    profile,
    question,
    externalContext: context,
    outputLanguage,
    questionAnalysis,
    evidence,
    pakistanContext,
    agentMatches,
    coverageMode: mode,
    subjectivityLevel: style.subjectivity_level,
    residentMemoryPack,
  });
  const relevance = relevanceScore(questionAnalysis, evidence, pakistanContext, answer);
  const body = {
    resident_id: respondentId,
    display_name: cleanText(profile.display_name),
    answer_title: makeAnswerTitle(answer),
    answer,
    decision: inferDecision(answer),
    relevance_score: relevance,
    confidence_label: confidenceLabel(relevance),
    supporting_basis: supportingBasis(profile, evidence, pakistanContext),
    coverage_mode: mode,
    style_profile: {
      subjectivity_level: style.subjectivity_level,
      label: style.label,
    },
    evidence_used: evidenceResult.diagnostics,
    model_required: false,
  };
  if (debug) {
    body.hidden_diagnostics = {
      question_analysis: questionAnalysis,
      resident_self_context: buildResidentSelfContext(profile),
      resident_memory_pack: residentMemoryPack,
      pakistan_context_used: pakistanContext,
      agent_matches: agentMatches,
      evidence_ids: evidence.map((item) => item.evidence_id),
      evidence_used: evidenceResult.diagnostics,
    };
  }
  return { status: 200, body };
}

export async function askTown({
  state,
  question,
  context = "",
  outputLanguage = "zh",
  coverageMode = "broad",
  subjectivityLevel = 50,
  selectedResidentIds = [],
  includeSurvey = true,
  debug = false,
}) {
  if (!hasDeepSeekKey()) {
    return { status: 428, body: makeModelRequiredPayload("town") };
  }
  const mode = normalizeCoverageMode(coverageMode);
  const style = styleProfile(subjectivityLevel);
  const selectedSet = new Set(asArray(selectedResidentIds).map(String));
  const residentPool = selectedSet.size
    ? state.residents.filter((resident) => selectedSet.has(resident.respondent_id))
    : state.residents;
  const settled = await Promise.all(
    residentPool.map((resident) =>
      residentBrain({
        state,
        respondentId: resident.respondent_id,
        question,
        context,
        outputLanguage,
        coverageMode: mode,
        subjectivityLevel: style.subjectivity_level,
        debug,
      }),
    ),
  );
  const results = settled.filter((result) => result.status === 200).map((result) => result.body);
  const groups = {
    accepted: results.filter((item) => item.decision === "buy").map((item) => item.display_name),
    hesitant: results.filter((item) => item.decision === "conditional").map((item) => item.display_name),
    rejected: results.filter((item) => item.decision === "not_buy").map((item) => item.display_name),
    insufficient: results.filter((item) => item.decision === "cannot_judge").map((item) => item.display_name),
  };
  const highRelevance = results
    .filter((item) => item.relevance_score >= 0.65)
    .sort((a, b) => b.relevance_score - a.relevance_score)
    .slice(0, 5)
    .map((item) => `${item.display_name}: ${item.answer_title}`);
  const surveyContext = includeSurvey ? surveyPopulationContext(state, question) : null;
  return {
    status: 200,
    body: {
      summary_answer: [
        surveyContext?.highlights?.length
          ? `Questionnaire population (${surveyContext.population_count} survey-only residents): ${surveyContext.highlights.join("; ")}`
          : "",
        groups.accepted.length ? `More likely to accept: ${groups.accepted.join(" / ")}` : "",
        groups.hesitant.length ? `Hesitant or conditional: ${groups.hesitant.join(" / ")}` : "",
        groups.rejected.length ? `More likely to reject: ${groups.rejected.join(" / ")}` : "",
        highRelevance.length ? `High-relevance observations: ${highRelevance.join("; ")}` : "",
      ]
        .filter(Boolean)
        .join("\n"),
      resident_groups: groups,
      high_relevance_takeaways: highRelevance,
      coverage_mode: mode,
      selected_resident_count: residentPool.length,
      survey_included: Boolean(includeSurvey),
      style_profile: {
        subjectivity_level: style.subjectivity_level,
        label: style.label,
      },
      survey_context: surveyContext,
      resident_answers: results,
    },
  };
}

function reportTypeLabel(reportType) {
  if (reportType === "divergent_summary") return "发散结论报告";
  if (reportType === "origin_convergence") return "原点用户收敛报告";
  return "目标用户收敛报告";
}

function selectedReportResidents(state, selectedResidentIds = [], includeUsers = true) {
  if (!includeUsers) return [];
  const selectedSet = new Set(asArray(selectedResidentIds).map(String));
  if (!selectedSet.size) return state.residents;
  return state.residents.filter((resident) => selectedSet.has(resident.respondent_id));
}

function reportResidentContext(state, residents) {
  return residents.slice(0, 12).map((resident) => {
    const profile = getResidentProfile(state, resident.respondent_id);
    const publicProfile = profile ? publicResidentDetail(profile) : publicResident(resident);
    const evidence = state.evidence
      .filter((item) => item.respondent_id === resident.respondent_id)
      .slice(0, 6)
      .map((item) => ({
        evidence_id: item.evidence_id,
        module: item.interview_module,
        dimension: evidenceDimension(item),
        question: truncateText(item.question_text_raw, 180),
        answer: truncateText(item.answer_text_clean, 420),
      }));
    return {
      respondent_id: resident.respondent_id,
      display_name: resident.display_name,
      current_phone_raw: resident.current_phone_raw,
      profile: publicProfile,
      evidence,
    };
  });
}

function reportKnowledgeContext(state, includeKnowledge, includeSurvey) {
  const knowledge = includeKnowledge
    ? state.market.slice(0, 20).map((item) => ({
        market_id: item.market_id,
        title: item.title,
        tags: item.tags || [],
        text: truncateText(item.quote_display_text || item.text || item.embedding_text, 520),
      }))
    : [];
  return {
    market_knowledge: knowledge,
    survey_summary: includeSurvey
      ? {
          population_count: state.surveyPopulation.length,
          distributions: state.surveySummary?.distributions || {},
          privacy_note: state.surveySummary?.privacy_note || "",
        }
      : null,
  };
}

function targetUserConvergenceGuide() {
  return [
    "【通用目标用户收敛逻辑，可复用于 HOT、NOTE、CAMON 等项目】",
    "1. 目标用户收敛先问“谁能贡献销量”，不是先问“谁最有态度、最潮、最会传播”。目标用户是主流购买与规模转化人群。",
    "2. 目标用户核心考核：收入价值、规模可能、转化率、ASP、近期换机需求、产品卖点匹配度、形象风险。形象价值不能拖后腿，但不要求承担精神内核。",
    "3. 目标用户必须同时检查：是否有真实购买能力或明确预算区间；是否有近期换机需求或旧机痛点；产品卖点是否击中购买理由；人群规模是否支撑销量；是否会拉低品牌形象。",
    "4. 原点用户从目标用户或候选样本中进一步筛选，考核社会价值、形象价值、主动传播、主角感、表达欲、小圈层影响力和带动目标用户的能力。原点用户不一定贡献最大销量。",
    "5. 辐射用户不是首要转化对象，通常当前购买意愿弱或证据不足，但可能被朋友、门店、口碑、社交展示、原点用户或目标用户外溢影响激活。",
    "6. 每个样本必须先归类为：原点用户候选、目标用户候选、辐射用户候选、暂不纳入/待验证。归类后再写报告，不允许直接从材料跳到大段结论。",
    "7. 所有关键判断必须标注证据强度：强证据 / 中证据 / 弱证据 / 待验证。没有深访、问卷或知识库证据时必须写“待验证”，不能编造动机、收入、影响力或购买意愿。",
    "8. 最终策略必须接受双重检验：短期销量贡献 + 3-5 年策略持续性。短期只看销量会误判原点，长期只看调性会误判目标。",
  ].join("\n");
}

function reportFormattingGuide() {
  return [
    "【报告排版要求】",
    "请输出 Markdown 格式报告，使用 ## / ### 标题、表格、短段落、加粗结论和要点列表。",
    "报告开头必须有一个“## 核心结论卡片”，用 2-4 行给出最重要结论；第一行必须是加粗的一句话核心结论。",
    "用户分层、样本归类、证据强度必须优先用 Markdown 表格展示。",
    "每个报告末尾必须有“## 最终结论”，且最终结论只写一句可复制进汇报材料的描述性定义。",
  ].join("\n");
}

function reportSystemPrompt(reportType) {
  const base = [
    "你是面向手机 GTM 项目的用户洞察报告分析师，擅长从问卷、深访、市场知识库中收敛目标用户、原点用户和辐射用户。",
    "必须基于提供的用户库、深访证据、问卷汇总和市场知识库作答；没有证据时要标注为待验证，不要编造事实。",
    "请用中文输出正式报告，不要口语化，不要聊天式表达。",
    "报告必须结构化，使用清晰标题、编号小节、表格和要点列表；每个判断尽量说明证据来源或依据。",
    "需要区分原点用户、目标用户和辐射用户：原点用户代表精神内核和口碑，目标用户代表规模购买和销量，辐射用户代表被影响后可能转化的人群。",
    "严禁把“销量主力”和“精神内核代表”混为一类；严禁把“潮流青年”“有影响力的人”直接等同于目标用户。",
    targetUserConvergenceGuide(),
    reportFormattingGuide(),
  ];
  if (reportType === "divergent_summary") {
    return [
      ...base,
      "本次报告是发散结论报告：重点总结这部分用户的共性、差异、机会点、矛盾和后续假设。",
      "不要强行收敛成唯一画像；可以保留多个可能方向，但每个方向必须标明更接近原点用户、目标用户还是辐射用户，并说明依据和不确定性。",
    ].join("\n");
  }
  if (reportType === "origin_convergence") {
    return [
      ...base,
      "本次报告是原点用户收敛报告：目标不是寻找销量最大的人，而是从目标用户和候选样本中识别最能代表品牌精神内核、最能制造早期口碑和带动他人的一小群人。",
      "请复用以下可迁移方法：先列出表面接近者，再根据深访证据排除缺少自我标识、主角感、主动表达或传播意愿的人；再寻找更接近者；再从表面标签进入底层动机；最后形成可复用于新项目的原点用户定义。",
      "HOT70 样例方法：社群负责人和 MKT MTO 有影响力但缺少自我标识和主角感，因此被排除；Rahim 具备尝新、不盲从、潮流、圈层影响力，得到中间定义“小圈子里具有影响力的潮流青年”；继续深访后发现更本质的共同点不是潮，而是天生想当主角、有态度、希望被看见和被追随；HOT 用户更像经营自己，NOTE 用户更像经营事业。",
      "输出必须说明从候选到排除、从中间定义到本质定义的收敛路径，不能只给静态画像。",
    ].join("\n");
  }
  return [
    ...base,
    "本次报告是目标用户收敛报告：先判断谁代表主流消费机会、谁能贡献销量，再说明他们为什么可能购买、收入价值、规模可能、形象风险和与原点用户的差异。",
    "目标用户报告必须先完成样本归类与证据强度判断，再输出目标用户定义。不能先写漂亮画像再倒推证据。",
    "最终结论必须包含一个单独小节，标题为「最终结论」。该小节只能写一句描述性目标用户定义，格式类似：HOT70 的目标用户是……的人群。",
  ].join("\n");
}

function reportOutputContract(reportType) {
  if (reportType === "divergent_summary") {
    return [
      "请用 Markdown 按以下结构输出：",
      "## 核心结论卡片",
      "## 1. 用户共性",
      "## 2. 关键差异",
      "## 3. 可发散的机会方向",
      "要求用表格标明每个方向对应原点用户、目标用户或辐射用户。",
      "## 4. 与知识库/问卷汇总的相互印证",
      "## 5. 风险与待验证假设",
      "## 6. 下一步建议",
      "## 最终结论",
      "注意：最终结论只能写一句话，说明当前最值得继续验证的方向。",
    ].join("\n");
  }
  if (reportType === "origin_convergence") {
    return [
      "请用 Markdown 按以下结构输出：",
      "## 核心结论卡片",
      "## 1. 原点用户收敛结论",
      "## 2. 候选样本与表面接近原因",
      "要求用表格列出样本、表面接近原因、证据强度、关键证据。",
      "## 3. 排除样本及排除依据",
      "## 4. 中间定义与不足",
      "## 5. 底层动机提炼",
      "## 6. 原点用户与目标用户/辐射用户的关系",
      "## 7. 可复用于其他项目的原点用户收敛方法",
      "## 最终结论",
      "注意：第 7 节要沉淀成方法论，适用于新的调研项目；最终结论必须用一句描述性话术定义原点用户。",
    ].join("\n");
  }
  return [
    "请用 Markdown 按以下结构输出：",
    "## 核心结论卡片",
    "第一行用加粗文字写一句话核心结论。",
    "## 1. 目标用户定义",
    "说明谁是主流购买与销量来源，而不是谁最潮或最会传播。",
    "## 2. 用户策略环分层",
    "必须用表格展示原点用户、目标用户、辐射用户的角色、考核维度、在本项目中的判断。",
    "## 3. 样本归类与证据表",
    "必须用表格列出样本、建议归类、证据强度、纳入/排除理由、关键证据或 evidence_id。没有证据写待验证。",
    "## 4. 购买动因与收入价值",
    "说明预算、换机痛点、功能诉求、转化触发、ASP 或价格接受度。",
    "## 5. 形象风险与排除人群",
    "说明哪些人群会拖累品牌形象、转化不稳或证据不足。",
    "## 6. 原点/目标/辐射关系",
    "说明原点如何带动目标，目标如何贡献销量，辐射如何被外溢激活。",
    "## 7. 策略建议",
    "必须同时覆盖短期销量贡献和 3-5 年策略持续性。",
    "## 最终结论",
    "注意：「最终结论」只能有一句话，而且必须是一句描述性的目标用户定义。",
  ].join("\n");
}

async function callReportDeepSeek({ reportType, researchTopic, sourceReport = "", residents, knowledgeContext, dataSources }) {
  const model = process.env.DEEPSEEK_MODEL || "deepseek-chat";
  const body = {
    model,
    messages: [
      {
        role: "system",
        content: reportSystemPrompt(reportType),
      },
      {
        role: "user",
        content: JSON.stringify(
          {
            research_topic: researchTopic,
            source_report: truncateText(sourceReport, 5000),
            report_type: reportType,
            report_type_label: reportTypeLabel(reportType),
            data_sources: dataSources,
            user_library: residents,
            knowledge_context: knowledgeContext,
            output_contract: reportOutputContract(reportType),
          },
          null,
          2,
        ),
      },
    ],
    temperature: reportType === "divergent_summary" ? 0.58 : 0.36,
  };
  const response = await fetch("https://api.deepseek.com/v1/chat/completions", {
    method: "POST",
    headers: {
      authorization: `Bearer ${process.env.DEEPSEEK_API_KEY}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const err = await response.text();
    throw new Error(`DeepSeek API error ${response.status}: ${err.slice(0, 300)}`);
  }
  const payload = await response.json();
  return payload.choices?.[0]?.message?.content?.trim() || "";
}

function outlineSystemPrompt() {
  return [
    "你是资深用户洞察研究员，擅长为手机消费者深访生成可直接执行的访谈大纲。",
    "必须基于访谈对象信息、访谈主题和提供的知识库上下文设计问题；没有证据时写成待验证假设，不要编造对象事实。",
    "请用中文输出正式访谈大纲，不要聊天式表达。",
    "大纲必须适合一线访谈执行：问题自然、非诱导、由浅入深，能帮助研究员追问真实生活场景、换机决策、预算、品牌认知、产品卖点反应和潜在阻碍。",
    "如果用户提供上一版大纲和修改意见，请保留仍然有效的结构，按修改意见重写并优化。",
    reportFormattingGuide(),
    "【访谈大纲固定结构】",
    "## 核心结论卡片",
    "## 1. 访谈目标与关键假设",
    "## 2. 访谈对象理解",
    "## 3. 访谈结构与时间分配",
    "## 4. 开场破冰",
    "## 5. 主题模块",
    "## 6. 关键追问清单",
    "## 7. 观察点与记录重点",
    "## 8. 风险与避免诱导",
    "## 9. 结束问题",
    "每个主题模块尽量用 Markdown 表格展示：模块、主问题、追问、记录重点、对应假设。",
  ].join("\n");
}

function outlineAttachmentsContext(attachments = []) {
  return asArray(attachments)
    .slice(0, 8)
    .map((item, index) => ({
      name: cleanText(item?.name) || `attachment-${index + 1}`,
      type: cleanText(item?.type),
      size: Number(item?.size || 0),
      text: truncateText(item?.text || item?.content || "", 1800),
    }))
    .filter((item) => item.text);
}

async function callOutlineDeepSeek({
  interviewTopic,
  intervieweeProfile,
  attachments,
  includeKnowledge,
  knowledgeContext,
  previousOutline = "",
  revisionInstruction = "",
  dataSources,
}) {
  const model = process.env.DEEPSEEK_MODEL || "deepseek-chat";
  const body = {
    model,
    messages: [
      {
        role: "system",
        content: outlineSystemPrompt(),
      },
      {
        role: "user",
        content: JSON.stringify(
          {
            interview_topic: interviewTopic,
            interviewee_profile: truncateText(intervieweeProfile, 5000),
            attachments,
            include_knowledge: includeKnowledge,
            knowledge_context: knowledgeContext,
            previous_outline: truncateText(previousOutline, 7000),
            revision_instruction: truncateText(revisionInstruction, 1600),
            data_sources: dataSources,
            output_contract:
              "请输出 Markdown 访谈大纲。必须包含固定结构；主题模块必须有主问题、追问、记录重点；问题要开放、中性、可执行。",
          },
          null,
          2,
        ),
      },
    ],
    temperature: revisionInstruction ? 0.42 : 0.38,
  };
  const response = await fetch("https://api.deepseek.com/v1/chat/completions", {
    method: "POST",
    headers: {
      authorization: `Bearer ${process.env.DEEPSEEK_API_KEY}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const err = await response.text();
    throw new Error(`DeepSeek API error ${response.status}: ${err.slice(0, 300)}`);
  }
  const payload = await response.json();
  return payload.choices?.[0]?.message?.content?.trim() || "";
}

export async function generateInterviewOutline({ state, input = {} }) {
  const interviewTopic = cleanText(input.interview_topic || input.interviewTopic || input.topic);
  const intervieweeProfile = cleanText(input.interviewee_profile || input.intervieweeProfile || input.profile);
  const includeKnowledge = input.include_knowledge !== false && input.includeKnowledge !== false;
  const attachments = outlineAttachmentsContext(input.attachments || []);
  const revisionInstruction = cleanText(input.revision_instruction || input.revisionInstruction);
  const previousOutline = cleanText(input.previous_outline || input.previousOutline);

  if (!interviewTopic) {
    return { status: 400, body: { error: "interview_topic is required." } };
  }
  if (!intervieweeProfile && !attachments.length) {
    return { status: 400, body: { error: "interviewee_profile or readable attachments are required." } };
  }
  if (!hasDeepSeekKey()) {
    return { status: 428, body: makeModelRequiredPayload("interview-outline") };
  }

  const dataSources = {
    interviewee_profile: Boolean(intervieweeProfile),
    attachment_count: attachments.length,
    knowledge_library: includeKnowledge,
    market_knowledge_count: includeKnowledge ? state.market.length : 0,
  };
  const outline = await callOutlineDeepSeek({
    interviewTopic,
    intervieweeProfile,
    attachments,
    includeKnowledge,
    knowledgeContext: reportKnowledgeContext(state, includeKnowledge, true),
    previousOutline,
    revisionInstruction,
    dataSources,
  });

  return {
    status: 200,
    body: {
      title: revisionInstruction ? "访谈大纲（修改版）" : "访谈大纲",
      interview_topic: interviewTopic,
      generated_at: new Date().toISOString(),
      data_sources: dataSources,
      outline,
    },
  };
}

export async function generateInsightReport({ state, input = {} }) {
  const researchTopic = cleanText(input.research_topic || input.researchTopic || input.topic);
  const allowedReportTypes = new Set(["target_convergence", "divergent_summary", "origin_convergence"]);
  const reportType = allowedReportTypes.has(input.report_type) ? input.report_type : "target_convergence";
  const includeUsers = input.include_users !== false && input.includeUsers !== false;
  const includeKnowledge = input.include_knowledge !== false && input.includeKnowledge !== false;
  const includeSurvey = input.include_survey !== false && input.includeSurvey !== false;
  if (!includeUsers && !includeKnowledge && !includeSurvey) {
    return { status: 400, body: { error: "At least one data source is required." } };
  }
  if (!researchTopic) {
    return { status: 400, body: { error: "research_topic is required." } };
  }
  if (!hasDeepSeekKey()) {
    return { status: 428, body: makeModelRequiredPayload("insight-report") };
  }
  const selectedIds = input.selected_resident_ids || input.selectedResidentIds || [];
  const residents = selectedReportResidents(state, selectedIds, includeUsers);
  if (includeUsers && !residents.length) {
    return { status: 400, body: { error: "No matching residents were found for the selected user library scope." } };
  }
  const dataSources = {
    user_library: includeUsers,
    selected_resident_count: residents.length,
    knowledge_library: includeKnowledge,
    market_knowledge_count: includeKnowledge ? state.market.length : 0,
    survey_summary: includeSurvey,
    survey_population_count: includeSurvey ? state.surveyPopulation.length : 0,
  };
  const report = await callReportDeepSeek({
    reportType,
    researchTopic,
    sourceReport: input.source_report || input.sourceReport || "",
    residents: reportResidentContext(state, residents),
    knowledgeContext: reportKnowledgeContext(state, includeKnowledge, includeSurvey),
    dataSources,
  });
  return {
    status: 200,
    body: {
      title: reportTypeLabel(reportType),
      report_type: reportType,
      report_type_label: reportTypeLabel(reportType),
      research_topic: researchTopic,
      generated_at: new Date().toISOString(),
      data_sources: dataSources,
      report,
    },
  };
}

export function publicResidentDetail(profile) {
  if (!profile) return null;
  return {
    respondent_id: profile.respondent_id,
    display_name: cleanText(profile.display_name),
    current_phone_raw: profile.current_phone_raw,
    base_profile: profile.base_profile || profile.profile || {},
    life_context: profile.life_context || profile.profile || {},
    mobile_decision_model: profile.mobile_decision_model || profile.psychological_model || {},
    pakistan_context_overlay: profile.pakistan_context_overlay || [],
    representative_quotes: profile.representative_quotes || [],
    evidence_coverage: profile.evidence_coverage || {},
    tags: profile.profile?.tags || profile.base_profile?.tags || profile.tags || [],
    tag_groups: profile.profile?.tag_groups || profile.base_profile?.tag_groups || {},
    empathy_card: profile.empathy_card || null,
  };
}

