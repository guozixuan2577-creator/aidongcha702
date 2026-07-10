import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const dataDir = path.join(rootDir, "data", "processed");
const residentProfileDir = path.join(dataDir, "residents");
const runtimeDataDir = process.env.AI_INSIGHTS_DATA_DIR || path.join(os.tmpdir(), "ai-insights-data", "processed");
const runtimeResidentProfileDir = path.join(runtimeDataDir, "residents");

let cachedState = null;

async function readJson(filePath, fallback) {
  try {
    return JSON.parse(await fs.readFile(filePath, "utf-8"));
  } catch {
    return fallback;
  }
}

function runtimePathFor(filePath) {
  const relativePath = path.relative(dataDir, filePath);
  if (relativePath.startsWith("..") || path.isAbsolute(relativePath)) return filePath;
  return path.join(runtimeDataDir, relativePath);
}

async function readLayeredJson(filePath, fallback) {
  const base = await readJson(filePath, fallback);
  return readJson(runtimePathFor(filePath), base);
}
async function loadResidentProfiles() {
  const map = new Map();
  for (const directory of [residentProfileDir, runtimeResidentProfileDir]) {
    try {
      const files = await fs.readdir(directory);
      for (const file of files.filter((name) => name.endsWith(".json"))) {
        const profile = await readJson(path.join(directory, file), null);
        if (profile?.respondent_id) map.set(profile.respondent_id, profile);
      }
    } catch {
      // Vercel can still boot if detailed resident files are missing.
    }
  }
  return map;
}

export async function loadTownState() {
  if (cachedState) return cachedState;
  cachedState = {
    residents: await readLayeredJson(path.join(dataDir, "residents.json"), []),
    evidence: await readLayeredJson(path.join(dataDir, "interview_evidence.json"), []),
    market: await readLayeredJson(path.join(dataDir, "market_knowledge.json"), []),
    report: await readLayeredJson(path.join(dataDir, "raw_import_report.json"), {}),
    researchProjects: await readLayeredJson(path.join(dataDir, "research_projects.json"), []),
    surveyPopulation: await readLayeredJson(path.join(dataDir, "survey_population.json"), []),
    surveySummary: await readLayeredJson(path.join(dataDir, "survey_summary.json"), {}),
    importedUsers: await readLayeredJson(path.join(dataDir, "imported_users.json"), []),
    residentProfiles: await loadResidentProfiles(),
  };
  return cachedState;
}

async function writeJson(filePath, payload) {
  const targetPath = process.env.VERCEL ? runtimePathFor(filePath) : filePath;
  try {
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.writeFile(targetPath, JSON.stringify(payload, null, 2), "utf-8");
  } catch (error) {
    if (!["EROFS", "EACCES", "EPERM"].includes(error?.code)) throw error;
    const fallbackPath = runtimePathFor(filePath);
    await fs.mkdir(path.dirname(fallbackPath), { recursive: true });
    await fs.writeFile(fallbackPath, JSON.stringify(payload, null, 2), "utf-8");
  }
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
  await writeJson(path.join(dataDir, "research_projects.json"), next);
  state.researchProjects = next;
  return { status: 201, body: project };
}

export async function importUserMaterial(state, input = {}) {
  const userType = input.user_type || input.userType;
  const projectId = input.project_id || input.projectId;
  if (!["qualitative", "quantitative"].includes(userType)) {
    return { status: 400, body: { error: "user_type must be qualitative or quantitative." } };
  }
  if (!projectId || !state.researchProjects.find((item) => item.project_id === projectId && item.status !== "hidden")) {
    return { status: 400, body: { error: "A valid project_id is required." } };
  }

  const rawItems = Array.isArray(input.items) && input.items.length ? input.items : parseStructuredItems(input);
  const items = userType === "quantitative" ? expandQuantitativeImportItems(rawItems) : rawItems;
  const importedItems = [];
  let residents = [...state.residents];
  let evidence = [...state.evidence];
  let surveyPopulation = [...state.surveyPopulation];
  let createdQualitative = 0;
  let createdQuantitative = 0;

  for (const [index, rawItem] of items.entries()) {
    const itemInput = { ...input, ...(rawItem && typeof rawItem === "object" ? rawItem : {}) };
    const displayName =
      cleanText(itemInput.display_name || itemInput.displayName || itemInput.name) ||
      `${userType === "qualitative" ? "Qualitative" : "Survey"} import ${index + 1}`;
    const sourceFilename = cleanText(itemInput.source_filename || itemInput.sourceFilename || input.source_filename || input.sourceFilename || "");
    const materialText = cleanText(itemInput.material_text || itemInput.materialText || input.material_text || input.materialText || "");
    const imported = {
      imported_user_id: `${projectId}_${userType}_${Date.now()}_${index + 1}`,
      project_id: projectId,
      user_type: userType,
      display_name: displayName,
      source_filename: sourceFilename,
      material_text: truncateText(materialText, 8000),
      structured_payload: rawItem && typeof rawItem === "object" ? rawItem : null,
      status: "imported",
      imported_at: new Date().toISOString(),
    };

    if (userType === "qualitative") {
      const respondentId = slugifyId(`${projectId}-${displayName}-${Date.now()}-${index + 1}`, "imported-agent");
      const evidenceId = `IMP_${respondentId.toUpperCase().replace(/[^A-Z0-9]+/g, "_")}_0001`;
      const profile = {
        respondent_id: respondentId,
        display_name: displayName,
        current_phone_raw: cleanText(itemInput.current_phone_raw || itemInput.currentPhone || itemInput.current_model || itemInput.currentModel || ""),
        source: "management_import",
        profile: {
          source: "management_import",
          life_stage: cleanText(itemInput.life_stage || itemInput.lifeStage || ""),
          occupation_or_role: cleanText(itemInput.occupation_or_role || itemInput.occupationOrRole || ""),
          city_or_area: cleanText(itemInput.city_or_area || itemInput.cityOrArea || ""),
          family_context: truncateText(materialText, 700),
          future_goal: "",
          phone_usage_scenario: normalizeList(itemInput.phone_usage_scenario || itemInput.phoneUsageScenario),
          valued_features: normalizeList(itemInput.valued_features || itemInput.valuedFeatures),
          pain_points: normalizeList(itemInput.pain_points || itemInput.painPoints),
          mentioned_brands: normalizeList(itemInput.mentioned_brands || itemInput.mentionedBrands),
          price_sensitivity: cleanText(itemInput.price_sensitivity || itemInput.priceSensitivity || "unclear"),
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
          trust_sources: normalizeList(itemInput.trust_sources || itemInput.trustSources),
          motivations: [truncateText(materialText, 700)].filter(Boolean),
          do_not_infer_beyond: "This imported agent only knows the uploaded qualitative material; do not invent missing life details.",
        },
        pakistan_context_overlay: [],
      };
      residents.push(profile);
      evidence.push({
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
        tags: ["management_import", projectId],
        citation_label: `${displayName} / management import`,
        embedding_text: [displayName, materialText, projectId].join(" | "),
      });
      await writeJson(path.join(residentProfileDir, `${respondentId}.json`), detailedProfile);
      imported.processed_as = "qualitative_agent";
      imported.respondent_id = respondentId;
      imported.evidence_id = evidenceId;
      createdQualitative += 1;
    } else {
      const record = normalizeSurveyRecord(rawItem && typeof rawItem === "object" ? rawItem : {}, itemInput, index);
      surveyPopulation.push(record);
      imported.processed_as = "survey_population_record";
      imported.survey_user_id = record.survey_user_id;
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

  await writeJson(path.join(dataDir, "imported_users.json"), importedUsers);
  await writeJson(path.join(dataDir, "research_projects.json"), projects);
  await writeJson(path.join(dataDir, "residents.json"), residents);
  await writeJson(path.join(dataDir, "interview_evidence.json"), evidence);
  await writeJson(path.join(dataDir, "survey_population.json"), surveyPopulation);
  await writeJson(path.join(dataDir, "survey_summary.json"), surveySummaryNext);
  state.importedUsers = importedUsers;
  state.researchProjects = projects;
  state.residents = residents;
  state.evidence = evidence;
  state.surveyPopulation = surveyPopulation;
  state.surveySummary = surveySummaryNext;
  state.residentProfiles = await loadResidentProfiles();
  return {
    status: 201,
    body: {
      imported_count: importedItems.length,
      qualitative_agents_created: createdQualitative,
      survey_records_created: createdQuantitative,
      imported_items: importedItems,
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

const userInsightMethodologyContext = {
  positioning:
    "用户洞察方法论是一套面向 GTM 的用户判断系统，目标不是描述用户现状，而是找到市场变化中的机会，锁定值得进攻的人群，并转化为产品概念、品牌认知和营销战役。",
  main_questions: [
    "市场正在发生什么变化",
    "变化释放了哪类机会",
    "哪群人最值得成为作战单元",
    "如何把人群洞察转成产品、品牌和战役动作",
  ],
  find_people_flow: [
    "先建立价位段约束，任何脱离价位段的人群结论都视为待验证",
    "用经济、权力、声望理解社会分层，并用 MECE 原则输出分层消费者地图",
    "先找 Delta，再做人群判断；Delta 可来自技术革新、生活方式变迁、新群体或价位段空档",
    "用信号 -> 行为 -> 需求链路判断变化是否真实",
    "用收入价值、形象价值、社会价值评估候选高价值人群",
  ],
  understand_people_flow: [
    "用成长背景 -> 价值观 -> 行为 -> 需求的链路解释人群定义",
    "情绪、身份和价值观判断必须有访谈证据或行为证据支撑",
    "用减法和加定语让人群定义变窄、变清晰",
    "输出集体情绪、进步方向和核心触发场景",
  ],
  strategy_loop: {
    origin_user:
      "原点用户是最早核心拥护者，具有高忠诚、高参与、高活跃，形象价值和社会价值高，代表品牌精神内核，并能影响目标用户和辐射用户。",
    target_user:
      "目标用户是主流消费群体，收入价值高，有明确购买力和转化可能，形象价值不能拖后腿。",
    radiation_user:
      "辐射用户是被原点用户和目标用户带动的外延人群，当前购买动机可能不强，用于扩大市场盘子和后续转化。",
  },
  hot70_strategy_loop: {
    origin_user:
      "天生想当主角的年轻人：正在把自己活成主角，乐观、自信、有表达欲，喜欢把自我标识经营得更有辨识度。",
    target_user:
      "大学生或初入职场年轻人：想让自己更有存在感、更有辨识度，希望变成别人模仿的范本。",
    radiation_user: "跟风购买者、学弟学妹和城镇青年，被目标层与原点层的表达、模仿和圈层影响带动。",
  },
  output_rules: [
    "报告必须回答价位段、消费者地图、Delta、候选高价值人群、原点/目标/辐射用户、三类价值、成长背景/价值观/行为/需求、产品/品牌/战役动作",
    "原点用户必须同时具备需求浓度和辐射性",
    "三种价值必须有功能、访谈或行为证据支撑，不能悬空",
    "纳入理由、排除理由和下一步验证问题都要明确",
    "数据缺口要列为待验证，不要编数",
  ],
};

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

function reportSystemPrompt(reportType) {
  const base = [
    "你是 HOT70 GTM 用户洞察报告分析师。",
    "必须基于提供的用户库、深访证据、问卷汇总和市场知识库作答；没有证据时要标注为待验证，不要编造事实。",
    "必须结合「用户洞察方法论」作答：先价位段、再 Delta、再 MECE 消费者地图，最后判断原点用户、目标用户和辐射用户。",
    "请用中文输出正式报告，不要口语化，不要聊天式表达。",
    "报告必须结构化，使用清晰标题、编号小节和要点列表；每个判断尽量说明证据来源或依据。",
    "需要区分原点用户、目标用户和辐射用户：原点用户代表精神内核和口碑，目标用户代表规模购买和销量，辐射用户代表被影响后可能转化的人群。",
    "所有用户价值判断必须拆成收入价值、形象价值、社会价值；没有证据的价值判断必须写成待验证。",
    "人群定义必须沿着成长背景 -> 价值观 -> 行为 -> 需求展开，不能只堆叠年龄、职业、兴趣等表层标签。",
  ];
  if (reportType === "divergent_summary") {
    return [
      ...base,
      "本次报告是发散结论报告：重点总结这部分用户的共性、差异、机会点、矛盾和后续假设。",
      "不要强行收敛成唯一画像；可以保留多个可能方向，但要说明依据和不确定性。",
    ].join("\n");
  }
  if (reportType === "origin_convergence") {
    return [
      ...base,
      "本次报告是原点用户收敛报告：目标不是寻找销量最大的人，而是从目标用户和候选样本中识别最能代表品牌精神内核、最能制造早期口碑和带动他人的一小群人。",
      "原点用户判断必须同时验证需求浓度和辐射性：浓度看共同情绪、进步方向和核心场景是否集中；辐射性看其社会影响力、自我表达能力和能否带动目标/辐射用户。",
      "请复用以下可迁移方法：先列出表面接近者，再根据深访证据排除缺少自我标识、主角感、主动表达、传播意愿或圈层影响力的人；再寻找更接近者；再从表面标签进入底层动机；最后形成可复用于新项目的原点用户定义。",
      "HOT70 当前策略环：原点用户是天生想当主角、正在把自己活成主角的年轻人；目标用户是想让自己更有存在感、更有辨识度，并希望变成别人模仿范本的大学生或初入职场年轻人；辐射用户是被表达、模仿和圈层影响带动的跟风购买者、学弟学妹和城镇青年。",
      "输出必须说明从候选到排除、从中间定义到本质定义、再到产品/品牌/战役动作的收敛路径，不能只给静态画像。",
    ].join("\n");
  }
  return [
    ...base,
    "本次报告是目标用户收敛报告：先锁定价位段和市场 Delta，再用消费者地图识别候选高价值人群，最后判断谁代表主流消费机会。",
    "目标用户必须优先证明收入价值和转化可能，同时检查形象价值是否拖后腿，并说明其与原点用户、辐射用户的关系。",
    "目标用户不能只等同于最大样本或历史购买者；必须解释新一代产品释放的下一代用户是谁，以及哪里正在发生变化。",
    "最终结论必须包含一个单独小节，标题为「最终结论」。该小节只能写一句描述性目标用户定义，格式类似：HOT70 的目标用户是……的人群。",
  ].join("\n");
}

function reportOutputContract(reportType) {
  if (reportType === "divergent_summary") {
    return [
      "请按以下结构输出：",
      "1. 核心摘要",
      "2. 用户共性",
      "3. 关键差异",
      "4. 可发散的机会方向",
      "5. 与知识库/问卷汇总的相互印证",
      "6. 风险与待验证假设",
      "7. 下一步建议",
    ].join("\n");
  }
  if (reportType === "origin_convergence") {
    return [
      "请按以下结构输出：",
      "1. 原点用户收敛结论",
      "2. 价位段、Delta 与策略环前提",
      "3. 候选样本与表面接近原因",
      "4. 排除样本及排除依据",
      "5. 需求浓度与辐射性验证",
      "6. 底层动机提炼：成长背景、价值观、行为、需求",
      "7. 三类价值评估：收入价值、形象价值、社会价值",
      "8. 原点用户与目标用户/辐射用户的关系",
      "9. 产品概念、品牌认知和战役动作启发",
      "10. 可复用于其他项目的原点用户收敛方法",
      "11. 最终原点用户定义",
      "注意：第 10 节要沉淀成方法论，适用于新的调研项目；第 11 节必须用一句描述性话术定义原点用户。",
    ].join("\n");
  }
  return [
    "请按以下结构输出：",
    "1. 核心判断",
    "2. 价位段约束与市场 Delta",
    "3. 消费者地图与 MECE 候选分层",
    "4. 候选高价值人群评估：收入价值、形象价值、社会价值",
    "5. 目标用户收敛：成长背景、价值观、行为、需求",
    "6. 原点用户、目标用户、辐射用户差异",
    "7. 被排除或暂缓纳入的人群及原因",
    "8. 产品概念、品牌认知和战役动作启发",
    "9. 下一步验证问题",
    "10. 最终结论",
    "注意：第 10 节「最终结论」只能有一句话，而且必须是一句描述性的目标用户定义。",
  ].join("\n");
}

function interviewOutlineSystemPrompt() {
  return [
    "你是一名资深用户洞察访谈主持人与研究设计师，擅长为手机产品、年轻消费者和新兴市场调研设计深访大纲。",
    "必须基于使用者提供的访谈对象基本信息、访谈主题、用户洞察方法论、知识库和问卷概况生成大纲；没有信息时写成待访谈验证，不要编造事实。",
    "大纲要能被访谈员直接使用，问题必须自然、开放、可追问，避免诱导式问法。",
    "请优先覆盖成长背景、生活场景、手机使用、品牌认知、购买决策、价格预算、功能取舍、社交影响、产品概念反馈和传播线索。",
    "需要体现洞察目标：从表层标签进入价值观、行为和需求，再判断原点用户、目标用户、辐射用户相关线索。",
    "请用中文输出正式访谈大纲，不要聊天式表达。",
  ].join("\n");
}

function interviewOutlineContract() {
  return [
    "请按以下结构输出：",
    "1. 访谈目标",
    "2. 访谈对象速写",
    "3. 访谈前假设与待验证点",
    "4. 访谈流程与时间分配",
    "5. 开场与破冰问题",
    "6. 核心模块问题",
    "   6.1 成长背景与日常生活",
    "   6.2 手机使用场景与痛点",
    "   6.3 品牌、渠道与信任来源",
    "   6.4 购买决策、预算与价格敏感",
    "   6.5 产品概念/功能/卖点反馈",
    "   6.6 自我表达、社交影响与传播线索",
    "7. 关键追问清单",
    "8. 访谈员观察点",
    "9. 证据记录模板",
    "10. 风险提醒与避免诱导的话术",
    "每个核心模块至少给出 4 个主问题，并为重要问题提供 1-2 个追问。",
  ].join("\n");
}

async function callInterviewOutlineDeepSeek({ intervieweeInfo, interviewTopic, revisionInstruction, knowledgeContext }) {
  const model = process.env.DEEPSEEK_MODEL || "deepseek-chat";
  const body = {
    model,
    messages: [
      {
        role: "system",
        content: interviewOutlineSystemPrompt(),
      },
      {
        role: "user",
        content: JSON.stringify(
          {
            interview_topic: interviewTopic,
            interviewee_basic_info: truncateText(intervieweeInfo, 6000),
            revision_instruction: truncateText(revisionInstruction, 1800),
            user_insight_methodology: userInsightMethodologyContext,
            knowledge_context: knowledgeContext,
            output_contract: interviewOutlineContract(),
          },
          null,
          2,
        ),
      },
    ],
    temperature: revisionInstruction ? 0.42 : 0.36,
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
  const intervieweeInfo = cleanText(input.interviewee_info || input.intervieweeInfo || input.basic_info || input.basicInfo);
  const revisionInstruction = cleanText(input.revision_instruction || input.revisionInstruction || "");
  if (!interviewTopic) {
    return { status: 400, body: { error: "interview_topic is required." } };
  }
  if (!intervieweeInfo) {
    return { status: 400, body: { error: "interviewee_info is required." } };
  }
  if (!hasDeepSeekKey()) {
    return { status: 428, body: makeModelRequiredPayload("interview-outline") };
  }
  const outline = await callInterviewOutlineDeepSeek({
    intervieweeInfo,
    interviewTopic,
    revisionInstruction,
    knowledgeContext: reportKnowledgeContext(state, true, true),
  });
  return {
    status: 200,
    body: {
      title: "访谈大纲",
      interview_topic: interviewTopic,
      generated_at: new Date().toISOString(),
      revision_instruction: revisionInstruction,
      outline,
    },
  };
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
            user_insight_methodology: userInsightMethodologyContext,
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
  };
}




