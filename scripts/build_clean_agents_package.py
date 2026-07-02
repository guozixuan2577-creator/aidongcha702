import json
import shutil
from collections import defaultdict
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SRC_DATA = ROOT / "data" / "processed"
OUT = ROOT / "dist" / "user-town-vercel-clean"
BAD_PATTERNS = ["鐢", "闂", "閸", "娲", "濠", "\ufffd"]


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def write_text(path, content):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8", newline="\n")


def write_json(path, payload):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8", newline="\n")


def clean_text(value):
    return " ".join(str(value or "").replace("\r", "\n").split())


def unique(values):
    result = []
    for value in values:
        if value and value not in result:
            result.append(value)
    return result


def compact_evidence(item):
    keep = [
        "evidence_id",
        "source_row",
        "source_column",
        "source_sheet",
        "respondent_id",
        "respondent_name_raw",
        "current_phone_raw",
        "interview_module",
        "question_id",
        "question_text_raw",
        "answer_text_raw",
        "answer_text_clean",
        "answer_language",
        "segment_type",
        "segment_granularity",
        "claim_summary_cn",
        "claim_summary_en",
        "life_stage",
        "occupation_or_role",
        "city_or_area",
        "family_context",
        "income_budget_signal",
        "future_goal",
        "daily_routine",
        "social_context",
        "phone_usage_scenario",
        "usage_frequency_signal",
        "key_apps_or_platforms",
        "pain_points",
        "valued_features",
        "purchase_trigger",
        "purchase_barrier",
        "decision_influencers",
        "channel_signal",
        "mentioned_brands",
        "mentioned_models",
        "brand_sentiment",
        "price_sensitivity",
        "feature_sensitivity",
        "status_signal",
        "beliefs",
        "motivations",
        "aspiration_signal",
        "trust_sources",
        "do_not_infer_beyond",
        "evidence_strength",
        "evidence_type",
        "supporting_quote",
        "confidence_score",
        "keywords_cn",
        "keywords_en",
        "tags",
        "embedding_text",
        "quote_display_text",
        "citation_label",
        "source_trace",
    ]
    return {key: item.get(key) for key in keep if key in item}


def build_profile(resident, evidence):
    profile = resident.get("profile", {})
    psychological = resident.get("psychological_model", {})
    return {
        "base_profile": {
            "life_stage": profile.get("life_stage"),
            "occupation_or_role": profile.get("occupation_or_role"),
            "city_or_area": profile.get("city_or_area"),
            "family_context": profile.get("family_context"),
            "future_goal": profile.get("future_goal"),
            "daily_routine": profile.get("daily_routine"),
        },
        "usage_and_life": {
            "phone_usage_scenario": profile.get("phone_usage_scenario", []),
            "trust_sources": profile.get("trust_sources", []),
            "representative_apps": unique(
                app for item in evidence for app in item.get("key_apps_or_platforms", [])
            ),
        },
        "mobile_decision_model": {
            "valued_features": profile.get("valued_features", []),
            "pain_points": profile.get("pain_points", []),
            "mentioned_brands": profile.get("mentioned_brands", []),
            "price_sensitivity": profile.get("price_sensitivity"),
            "motivations": psychological.get("motivations", []),
            "tradeoff_logic": psychological.get("tradeoff_logic", ""),
            "risk_aversion": psychological.get("risk_aversion", ""),
            "likely_response_pattern": psychological.get("likely_response_pattern", ""),
        },
        "evidence_coverage": resident.get("evidence_coverage", {}),
        "representative_quotes": resident.get("representative_quotes", []),
    }


def build_agent(resident, all_evidence):
    agent_id = resident["respondent_id"]
    respondent_evidence = [item for item in all_evidence if item.get("respondent_id") == agent_id]
    nonempty = [item for item in respondent_evidence if not item.get("is_empty_or_invalid") and clean_text(item.get("answer_text_clean"))]
    empty = [item for item in respondent_evidence if item.get("is_empty_or_invalid") or not clean_text(item.get("answer_text_clean"))]

    modules = defaultdict(list)
    for item in nonempty:
        module = item.get("interview_module") or "uncategorized"
        modules[module].append(compact_evidence(item))

    retrieval_index = {
        "modules": sorted(modules.keys()),
        "tags": unique(tag for item in nonempty for tag in item.get("tags", [])),
        "keywords_cn": unique(keyword for item in nonempty for keyword in item.get("keywords_cn", [])),
        "keywords_en": unique(keyword for item in nonempty for keyword in item.get("keywords_en", [])),
        "brands": unique(brand for item in nonempty for brand in item.get("mentioned_brands", [])),
        "models": unique(model for item in nonempty for model in item.get("mentioned_models", [])),
        "features": unique(feature for item in nonempty for feature in item.get("valued_features", [])),
        "scenarios": unique(scenario for item in nonempty for scenario in item.get("phone_usage_scenario", [])),
        "apps": unique(app for item in nonempty for app in item.get("key_apps_or_platforms", [])),
        "channels": unique(item.get("channel_signal") for item in nonempty if item.get("channel_signal")),
        "price_signals": unique(item.get("income_budget_signal") or item.get("purchase_barrier") for item in nonempty if item.get("income_budget_signal") or item.get("purchase_barrier")),
        "strong_evidence_ids": [item["evidence_id"] for item in nonempty if item.get("evidence_strength") == "strong"],
    }

    return {
        "agent_id": agent_id,
        "display_name": resident.get("display_name"),
        "current_phone_raw": resident.get("current_phone_raw"),
        "source": "data/processed residents.json + interview_evidence.json",
        "content_policy": "保留所有非空深访回答；空答只保留统计和行号；回答不得编造访谈未出现的个人经历。",
        "do_not_infer_beyond": resident.get("psychological_model", {}).get(
            "do_not_infer_beyond",
            "Only answer from this respondent's interview evidence; do not assume unmentioned usage scenarios or brand attitudes.",
        ),
        "full_profile": build_profile(resident, nonempty),
        "interview_modules": [
            {
                "module": module,
                "evidence_count": len(items),
                "evidence": items,
            }
            for module, items in sorted(modules.items())
        ],
        "all_evidence": [compact_evidence(item) for item in nonempty],
        "empty_or_missing_rows": {
            "count": len(empty),
            "rows": [
                {
                    "source_row": item.get("source_row"),
                    "interview_module": item.get("interview_module"),
                    "question_text_raw": item.get("question_text_raw"),
                    "evidence_id": item.get("evidence_id"),
                }
                for item in empty
            ],
        },
        "retrieval_index": retrieval_index,
        "stats": {
            "all_rows_for_agent": len(respondent_evidence),
            "nonempty_evidence_count": len(nonempty),
            "empty_or_invalid_count": len(empty),
            "module_count": len(modules),
        },
    }


PACKAGE_JSON = """{
  "name": "pk-user-town-clean-agents",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "check": "node --check lib/agent-core.js && node --check api/[...path].js && node --check public/app.js"
  },
  "description": "Clean Vercel package for Pakistan mobile interview agents."
}
"""


VERCEL_JSON = """{
  "functions": {
    "api/**/*.js": {
      "includeFiles": "data/**"
    }
  }
}
"""


ENV_EXAMPLE = """DEEPSEEK_API_KEY=your_deepseek_api_key
DEEPSEEK_MODEL=deepseek-chat
API_TOKEN=replace_with_a_private_token
"""


README = """# 巴基斯坦手机用户小镇 · 干净 Agent 版

这是一个可直接上传 GitHub 并部署到 Vercel 的干净项目包。

## 内容

- `data/agents/`：8 个详尽版用户 agent JSON，保留每位用户所有非空深访问答。
- `api/`：Vercel Serverless API。
- `lib/`：agent 召回和 DeepSeek 调用逻辑。
- `public/`：中文前端页面。

## Vercel 环境变量

```text
DEEPSEEK_API_KEY=你的 DeepSeek API Key
DEEPSEEK_MODEL=deepseek-chat
API_TOKEN=一个私密 token，用于 /api/brain/:agent_id
```

## 可用接口

- `GET /api/health`
- `GET /api/agents`
- `GET /api/agents/:id`
- `POST /api/ask-agent`
- `POST /api/ask-town`
- `POST /api/brain/:agent_id`

默认回答中文，默认 `coverage_mode=broad`，会尽量覆盖深访中相关的多个方面。
"""


AGENT_CORE_JS = r"""import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const dataDir = path.join(rootDir, "data");
const agentsDir = path.join(dataDir, "agents");

let cachedState = null;

async function readJson(filePath, fallback) {
  try {
    return JSON.parse(await fs.readFile(filePath, "utf-8"));
  } catch {
    return fallback;
  }
}

export async function loadState() {
  if (cachedState) return cachedState;
  const files = (await fs.readdir(agentsDir)).filter((file) => file.endsWith(".json")).sort();
  const agents = [];
  for (const file of files) {
    agents.push(await readJson(path.join(agentsDir, file), null));
  }
  cachedState = {
    agents: agents.filter(Boolean),
    market: await readJson(path.join(dataDir, "market_knowledge.json"), []),
  };
  return cachedState;
}

export function hasDeepSeekKey() {
  return Boolean(process.env.DEEPSEEK_API_KEY);
}

function getHeader(headers, name) {
  const lowerName = name.toLowerCase();
  for (const [key, value] of Object.entries(headers || {})) {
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

function coverageMode(value) {
  return value === "focused" ? "focused" : "broad";
}

function styleProfile(subjectivityLevel = 50) {
  const level = clampNumber(subjectivityLevel, 0, 100, 50);
  if (level <= 30) return { subjectivity_level: level, label: "客观", instruction: "偏研究员口吻，证据优先，清楚区分原文、推断和市场背景。" };
  if (level >= 70) return { subjectivity_level: level, label: "主观", instruction: "更像真实居民第一人称表达，可以有感受、犹豫和生活细节，但不能编造经历。" };
  return { subjectivity_level: level, label: "平衡", instruction: "兼顾证据和第一人称生活感，回答要像具体的人，而不是模板。" };
}

function tokenize(value) {
  const text = normalize(value);
  return [
    ...new Set([
      ...(text.match(/[\u4e00-\u9fff]{2,}/g) || []),
      ...(text.match(/[a-z0-9]{2,}/g) || []),
    ]),
  ].filter((token) => !["the", "and", "for", "with", "that", "this", "what", "why", "how", "手机", "用户"].includes(token));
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

function evidenceDimension(item) {
  const text = normalize([item.interview_module, item.question_text_raw, item.answer_text_clean, asArray(item.tags).join(" ")].join(" "));
  if (/family|friend|social|college|school|university|study|job|work|routine|daily|life|home/.test(text)) return "生活/家庭/学习工作/社交";
  if (/app|instagram|whatsapp|tiktok|youtube|netflix|game|drama|music|content|photo|video/.test(text)) return "App/内容/娱乐场景";
  if (/buy|purchase|journey|shop|channel|review|exchange|warranty|resale|trust|recommend/.test(text)) return "购机旅程/渠道/信任";
  if (/brand|infinix|tecno|samsung|vivo|oppo|iphone|realme|redmi|xiaomi|apple/.test(text)) return "品牌认知";
  if (/price|budget|pkr|rs\.?|expensive|cheap|pay|income|cost|value/.test(text)) return "价格预算";
  if (/camera|battery|charge|display|design|processor|performance|storage|ram|rom|5g|water|fingerprint|feature/.test(text)) return "功能/产品体验";
  if (/ad|advert|promotion|campaign|poster|influencer|marketing|launch/.test(text)) return "广告促销";
  return "其他深访细节";
}

function scoreEvidence(questionTokens, item) {
  return scoreDocument(
    questionTokens,
    [item.interview_module, item.question_text_raw, item.answer_text_clean, item.embedding_text].join("\n"),
    item.tags || [],
  ) + (item.evidence_strength === "strong" ? 1.5 : item.evidence_strength === "medium" ? 1 : 0.4);
}

function truncate(value, limit) {
  const text = cleanText(value);
  return text.length > limit ? `${text.slice(0, limit - 3)}...` : text;
}

function agentSummary(agent) {
  return {
    agent_id: agent.agent_id,
    display_name: agent.display_name,
    current_phone_raw: agent.current_phone_raw,
    stats: agent.stats,
    profile: agent.full_profile,
  };
}

export function listAgents(state) {
  return state.agents.map(agentSummary);
}

export function getAgent(state, agentId) {
  return state.agents.find((agent) => agent.agent_id === agentId) || null;
}

function selectMarketContext(state, question, limit = 4) {
  const tokens = tokenize(question);
  return state.market
    .map((item) => ({
      item,
      score: scoreDocument(tokens, [item.title, item.text, item.embedding_text].join("\n"), item.tags || []),
    }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => entry.item);
}

function selectEvidence(agent, question, mode) {
  const tokens = tokenize(question);
  const scored = agent.all_evidence
    .map((item) => ({ item, score: scoreEvidence(tokens, item), dimension: evidenceDimension(item) }))
    .sort((a, b) => b.score - a.score || Number(b.item.confidence_score || 0) - Number(a.item.confidence_score || 0));
  const selected = [];
  const seen = new Set();
  const add = (entry, reason) => {
    if (!entry?.item?.evidence_id || seen.has(entry.item.evidence_id)) return;
    seen.add(entry.item.evidence_id);
    selected.push({ ...entry, reason });
  };

  for (const entry of scored.filter((entry) => entry.score > 1.5).slice(0, mode === "broad" ? 10 : 7)) add(entry, "问题直接命中");
  if (!selected.length) for (const entry of scored.slice(0, mode === "broad" ? 6 : 4)) add(entry, "最佳可用证据");

  const dimensions = [...new Set(scored.map((entry) => entry.dimension))];
  for (const dimension of dimensions.slice(0, mode === "broad" ? dimensions.length : 4)) {
    add(scored.find((entry) => entry.dimension === dimension), `覆盖维度：${dimension}`);
  }
  for (const entry of scored.filter((entry) => entry.item.evidence_strength === "strong").slice(0, mode === "broad" ? 8 : 4)) add(entry, "强证据补充");

  const maxItems = mode === "broad" ? 24 : 12;
  return selected.slice(0, maxItems).map((entry) => ({
    ...entry.item,
    retrieval_reason: entry.reason,
    retrieval_dimension: entry.dimension,
  }));
}

function buildPrompt({ agent, question, evidence, marketContext, mode, style, outputLanguage }) {
  const evidenceText = evidence
    .map((item) => `- ${item.citation_label || item.evidence_id} | ${item.retrieval_dimension} | ${item.retrieval_reason}\nQ: ${truncate(item.question_text_raw, 260)}\nA: ${truncate(item.answer_text_clean, mode === "broad" ? 1000 : 650)}`)
    .join("\n");
  const marketText = marketContext
    .map((item) => `- ${item.citation_label || item.market_id}: ${truncate(item.quote_display_text || item.text, 520)}`)
    .join("\n");
  return {
    system: [
      "你是一个由真实深访资料构成的巴基斯坦手机用户 agent。",
      "回答时必须以当前 agent 的完整深访证据为边界，不能编造访谈中没有的个人经历。",
      mode === "broad" ? "当前是 broad 模式：开放问题要尽量覆盖生活、家庭、学习/工作、社交、娱乐/App、购机、品牌、价格、功能、广告、渠道、顾虑等相关方面。" : "当前是 focused 模式：先回答问题本身，只补充最相关的背景。",
      style.instruction,
      "回答要避免模板化，必须使用这个用户独有的细节或原话倾向。",
      outputLanguage === "en" ? "Use English." : "默认用中文回答，必要时保留英文原话关键词。",
    ].join("\n"),
    user: JSON.stringify(
      {
        user_question: question,
        coverage_mode: mode,
        style_profile: style,
        agent_profile: agent.full_profile,
        retrieval_index: agent.retrieval_index,
        selected_interview_evidence: evidenceText,
        market_context: marketText || "(none)",
        output_contract: {
          answer_title: "短标题",
          answer: "直接回答。broad 模式下要覆盖多个相关深访方面；说明哪些来自原文、哪些是画像推断、哪些是市场背景。",
          supporting_basis: "2-4 条依据",
        },
      },
      null,
      2,
    ),
  };
}

async function callDeepSeek(prompt, style) {
  if (!hasDeepSeekKey()) return null;
  const response = await fetch("https://api.deepseek.com/v1/chat/completions", {
    method: "POST",
    headers: {
      authorization: `Bearer ${process.env.DEEPSEEK_API_KEY}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: process.env.DEEPSEEK_MODEL || "deepseek-chat",
      messages: [
        { role: "system", content: prompt.system },
        { role: "user", content: prompt.user },
      ],
      temperature: style.subjectivity_level >= 70 ? 0.62 : style.subjectivity_level <= 30 ? 0.32 : 0.45,
    }),
  });
  if (!response.ok) throw new Error(`DeepSeek API error ${response.status}: ${(await response.text()).slice(0, 300)}`);
  const payload = await response.json();
  return payload.choices?.[0]?.message?.content?.trim() || "";
}

function answerTitle(answer) {
  const firstLine = String(answer || "").split(/\n+/).find(Boolean) || "Agent 回答";
  return firstLine.length > 42 ? `${firstLine.slice(0, 41)}...` : firstLine;
}

function modelRequired(agentId) {
  return {
    agent_id: agentId,
    answer_title: "需要配置 DeepSeek API Key",
    answer: "项目已准备好，但当前没有检测到 DEEPSEEK_API_KEY。请在 Vercel 环境变量中配置后重新部署。",
    supporting_basis: ["未检测到 DEEPSEEK_API_KEY", "API Key 只应放在 Vercel Environment Variables 中。"],
    model_required: true,
  };
}

export async function askAgent({ state, agentId, question, coverage_mode = "broad", subjectivity_level = 50, output_language = "zh", debug = false }) {
  const agent = getAgent(state, agentId);
  if (!agent) return { status: 404, body: { error: "Agent not found." } };
  if (!hasDeepSeekKey()) return { status: 428, body: modelRequired(agentId) };
  const mode = coverageMode(coverage_mode);
  const style = styleProfile(subjectivity_level);
  const evidence = selectEvidence(agent, question, mode);
  const marketContext = selectMarketContext(state, question, 4);
  const prompt = buildPrompt({ agent, question, evidence, marketContext, mode, style, outputLanguage: output_language });
  const answer = await callDeepSeek(prompt, style);
  const body = {
    agent_id: agent.agent_id,
    display_name: agent.display_name,
    current_phone_raw: agent.current_phone_raw,
    answer_title: answerTitle(answer),
    answer,
    coverage_mode: mode,
    style_profile: style,
    supporting_basis: evidence.slice(0, 4).map((item) => `${item.interview_module}: ${truncate(item.answer_text_clean, 150)}`),
    evidence_used: evidence.map((item) => ({
      evidence_id: item.evidence_id,
      source_row: item.source_row,
      interview_module: item.interview_module,
      dimension: item.retrieval_dimension,
      reason: item.retrieval_reason,
      citation_label: item.citation_label,
    })),
    model_required: false,
  };
  if (debug) body.hidden_prompt = prompt;
  return { status: 200, body };
}

export async function askTown({ state, question, coverage_mode = "broad", subjectivity_level = 50, output_language = "zh", debug = false }) {
  if (!hasDeepSeekKey()) return { status: 428, body: modelRequired("town") };
  const results = await Promise.all(
    state.agents.map((agent) =>
      askAgent({
        state,
        agentId: agent.agent_id,
        question,
        coverage_mode,
        subjectivity_level,
        output_language,
        debug,
      }),
    ),
  );
  const answers = results.filter((result) => result.status === 200).map((result) => result.body);
  return {
    status: 200,
    body: {
      question,
      agent_count: answers.length,
      summary_answer: answers.map((answer) => `${answer.display_name}: ${answer.answer_title}`).join("\n"),
      coverage_mode: coverageMode(coverage_mode),
      style_profile: styleProfile(subjectivity_level),
      agent_answers: answers,
    },
  };
}
"""


API_JS = r"""import {
  askAgent,
  askTown,
  authStatus,
  getAgent,
  hasDeepSeekKey,
  listAgents,
  loadState,
  requireBrainAuth,
} from "../lib/agent-core.js";

function setCors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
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

function getPath(req) {
  const url = new URL(req.url || "/", "http://localhost");
  return url.pathname.replace(/^\/api\/?/, "").split("/").filter(Boolean);
}

function badRequest(res, message) {
  return send(res, 400, { error: "Bad request", message });
}

export default async function handler(req, res) {
  setCors(res);
  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }

  try {
    const state = await loadState();
    const [resource, id] = getPath(req);

    if (req.method === "GET" && resource === "health") {
      const auth = authStatus(req.headers);
      return send(res, 200, {
        ok: true,
        runtime: "vercel-functions",
        agents: state.agents.length,
        market_knowledge: state.market.length,
        has_deepseek_key: hasDeepSeekKey(),
        api_token_configured: auth.apiConfigured,
      });
    }

    if (req.method === "GET" && resource === "agents" && !id) {
      return send(res, 200, listAgents(state));
    }

    if (req.method === "GET" && resource === "agents" && id) {
      const agent = getAgent(state, id);
      if (!agent) return send(res, 404, { error: "Agent not found." });
      return send(res, 200, agent);
    }

    if (req.method === "POST" && resource === "ask-agent") {
      const body = await readBody(req);
      const agentId = body.agent_id || body.respondent_id;
      if (!agentId) return badRequest(res, "agent_id is required.");
      if (!body.question) return badRequest(res, "question is required.");
      const result = await askAgent({
        state,
        agentId,
        question: body.question,
        coverage_mode: body.coverage_mode || "broad",
        subjectivity_level: body.subjectivity_level ?? 50,
        output_language: body.output_language || "zh",
        debug: Boolean(body.debug),
      });
      return send(res, result.status, result.body);
    }

    if (req.method === "POST" && resource === "ask-town") {
      const body = await readBody(req);
      if (!body.question) return badRequest(res, "question is required.");
      const result = await askTown({
        state,
        question: body.question,
        coverage_mode: body.coverage_mode || "broad",
        subjectivity_level: body.subjectivity_level ?? 50,
        output_language: body.output_language || "zh",
        debug: Boolean(body.debug),
      });
      return send(res, result.status, result.body);
    }

    if (resource === "brain") {
      if (req.method !== "POST") return send(res, 405, { error: "Method not allowed." });
      if (!requireBrainAuth(req.headers)) return send(res, 401, { error: "Unauthorized", message: "需要有效的 API_TOKEN。" });
      if (!id) return badRequest(res, "agent_id is required in /api/brain/:agent_id.");
      const body = await readBody(req);
      if (!body.question) return badRequest(res, "question is required.");
      const result = await askAgent({
        state,
        agentId: id,
        question: body.question,
        coverage_mode: body.coverage_mode || "broad",
        subjectivity_level: body.subjectivity_level ?? 50,
        output_language: body.output_language || "zh",
        debug: Boolean(body.debug),
      });
      return send(res, result.status, result.body);
    }

    return send(res, 404, { error: "Not found." });
  } catch (error) {
    return send(res, 500, {
      error: "Internal server error",
      message: error instanceof Error ? error.message : String(error),
    });
  }
}
"""


APP_JS = r"""const state = {
  agents: [],
  mode: "single",
};

const $ = (selector) => document.querySelector(selector);

const els = {
  healthBadge: $("#healthBadge"),
  agentSelect: $("#agentSelect"),
  agentList: $("#agentList"),
  agentCount: $("#agentCount"),
  questionInput: $("#questionInput"),
  languageSelect: $("#languageSelect"),
  coverageMode: $("#coverageMode"),
  subjectivityLevel: $("#subjectivityLevel"),
  subjectivityValue: $("#subjectivityValue"),
  answerArea: $("#answerArea"),
  askBtn: $("#askBtn"),
  sampleBtn: $("#sampleBtn"),
  refreshBtn: $("#refreshBtn"),
};

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: {
      "content-type": "application/json",
      ...(options.headers || {}),
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.message || data.answer || data.error || "请求失败");
    error.status = response.status;
    error.payload = data;
    throw error;
  }
  return data;
}

function agentTitle(agent) {
  return String(agent.display_name || agent.agent_id || "").replace(/\s+/g, " ").trim();
}

function tags(items, limit = 8) {
  const values = (Array.isArray(items) ? items : [items]).filter(Boolean).slice(0, limit);
  return values.length ? `<ul class="tag-list">${values.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>` : "";
}

function renderAgents() {
  els.agentCount.textContent = `${state.agents.length} 位`;
  els.agentSelect.innerHTML = state.agents
    .map((agent) => `<option value="${escapeHtml(agent.agent_id)}">${escapeHtml(agentTitle(agent))}</option>`)
    .join("");
  els.agentList.innerHTML = state.agents
    .map((agent) => {
      const profile = agent.profile || {};
      const base = profile.base_profile || {};
      const model = profile.mobile_decision_model || {};
      return `
        <article class="agent-card">
          <h3>${escapeHtml(agentTitle(agent))}</h3>
          <p>${escapeHtml(agent.current_phone_raw || "当前手机未知")}</p>
          <p>${escapeHtml([base.occupation_or_role, base.city_or_area].filter(Boolean).join(" / ") || "深访 agent")}</p>
          ${tags([...(model.valued_features || []).slice(0, 4), `${agent.stats?.nonempty_evidence_count || 0} 条深访证据`])}
        </article>
      `;
    })
    .join("");
}

function renderSingleAnswer(payload) {
  return `
    <article class="answer-card">
      <h3>${escapeHtml(payload.answer_title || "Agent 回答")}</h3>
      <div class="answer-meta">
        <span>${escapeHtml(payload.display_name || payload.agent_id || "Agent")}</span>
        <span>${escapeHtml(payload.coverage_mode || "broad")}</span>
        <span>${escapeHtml(payload.style_profile?.label || "平衡")}</span>
        <span>${escapeHtml((payload.evidence_used || []).length)} 条证据</span>
      </div>
      <p>${escapeHtml(payload.answer || "").replaceAll("\n", "<br />")}</p>
      ${renderEvidence(payload.evidence_used)}
    </article>
  `;
}

function renderEvidence(evidence) {
  const items = (evidence || []).slice(0, 8);
  if (!items.length) return "";
  return `
    <details class="evidence-box">
      <summary>本次调用的证据</summary>
      <ul>
        ${items.map((item) => `<li>${escapeHtml(item.citation_label || item.evidence_id)} · ${escapeHtml(item.dimension || "")}</li>`).join("")}
      </ul>
    </details>
  `;
}

function renderTownAnswer(payload) {
  return `
    <article class="answer-card">
      <h3>全镇汇总</h3>
      <p>${escapeHtml(payload.summary_answer || "").replaceAll("\n", "<br />")}</p>
    </article>
    ${(payload.agent_answers || []).map(renderSingleAnswer).join("")}
  `;
}

function renderModelRequired(payload) {
  return `
    <article class="answer-card">
      <h3>${escapeHtml(payload.answer_title || "需要配置 DeepSeek")}</h3>
      <p>${escapeHtml(payload.answer || "请在 Vercel 环境变量中配置 DEEPSEEK_API_KEY。")}</p>
    </article>
  `;
}

async function loadBasics() {
  const health = await fetch("/api/health").then((response) => response.json());
  els.healthBadge.textContent = health.has_deepseek_key ? "DeepSeek 已连接" : "待配置 DeepSeek";
  els.healthBadge.className = `status-pill ${health.has_deepseek_key ? "ready" : "warn"}`;
  state.agents = await api("/api/agents");
  renderAgents();
}

async function ask() {
  const question = els.questionInput.value.trim();
  if (!question) {
    els.answerArea.innerHTML = `<p class="empty-state">请先输入问题。</p>`;
    return;
  }
  els.askBtn.disabled = true;
  els.answerArea.innerHTML = `<p class="empty-state">Agent 正在读取深访证据并生成回答...</p>`;
  try {
    const body = {
      question,
      coverage_mode: els.coverageMode.value,
      subjectivity_level: Number(els.subjectivityLevel.value || 50),
      output_language: els.languageSelect.value,
    };
    if (state.mode === "single") {
      body.agent_id = els.agentSelect.value;
      els.answerArea.innerHTML = renderSingleAnswer(await api("/api/ask-agent", { method: "POST", body: JSON.stringify(body) }));
    } else {
      els.answerArea.innerHTML = renderTownAnswer(await api("/api/ask-town", { method: "POST", body: JSON.stringify(body) }));
    }
  } catch (error) {
    els.answerArea.innerHTML = error.status === 428 && error.payload ? renderModelRequired(error.payload) : `<p class="error-state">${escapeHtml(error.message)}</p>`;
  } finally {
    els.askBtn.disabled = false;
  }
}

function bindEvents() {
  document.querySelectorAll(".segment").forEach((button) => {
    button.addEventListener("click", () => {
      state.mode = button.dataset.mode;
      document.querySelectorAll(".segment").forEach((item) => item.classList.toggle("active", item === button));
      els.agentSelect.disabled = state.mode === "town";
    });
  });
  els.askBtn.addEventListener("click", ask);
  els.refreshBtn.addEventListener("click", () => loadBasics().catch(showLoadError));
  els.subjectivityLevel.addEventListener("input", () => {
    els.subjectivityValue.textContent = els.subjectivityLevel.value;
  });
  els.sampleBtn.addEventListener("click", () => {
    els.questionInput.value = "这个用户是怎样的人？他或她如何看待换手机、预算、品牌和功能？";
    els.questionInput.focus();
  });
}

function showLoadError(error) {
  els.agentList.innerHTML = `<p class="error-state">${escapeHtml(error.message)}</p>`;
}

bindEvents();
loadBasics().catch(showLoadError);
"""


INDEX_HTML = """<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>巴基斯坦手机用户小镇</title>
    <link rel="stylesheet" href="/styles.css" />
  </head>
  <body>
    <div class="app-shell">
      <header class="topbar">
        <div>
          <p class="eyebrow">AI Insights Town</p>
          <h1>巴基斯坦手机用户小镇</h1>
        </div>
        <button id="refreshBtn" class="icon-button" type="button" title="刷新">↻</button>
        <span id="healthBadge" class="status-pill">加载中</span>
      </header>

      <main class="workspace">
        <section class="panel chat-panel">
          <div class="section-head">
            <div>
              <p class="eyebrow">Town Brain</p>
              <h2>和深访 Agent 对话</h2>
            </div>
            <div class="segmented">
              <button class="segment active" data-mode="single" type="button">单聊</button>
              <button class="segment" data-mode="town" type="button">群聊</button>
            </div>
          </div>

          <div class="chat-controls">
            <label class="field">
              <span>居民 Agent</span>
              <select id="agentSelect"></select>
            </label>
            <label class="field">
              <span>覆盖范围</span>
              <select id="coverageMode">
                <option value="broad">尽量覆盖深访多方面</option>
                <option value="focused">聚焦当前问题</option>
              </select>
            </label>
            <label class="field">
              <span>输出语言</span>
              <select id="languageSelect">
                <option value="zh">中文</option>
                <option value="en">English</option>
              </select>
            </label>
            <label class="field">
              <span>主观程度 <strong id="subjectivityValue">50</strong></span>
              <input id="subjectivityLevel" type="range" min="0" max="100" step="5" value="50" />
            </label>
          </div>

          <label class="field question-field">
            <span>问题</span>
            <textarea id="questionInput" rows="5" placeholder="例如：这个用户是怎样的人？他或她如何看待换手机、预算、品牌和功能？"></textarea>
          </label>

          <div class="button-row">
            <button id="askBtn" class="primary-button" type="button">提问</button>
            <button id="sampleBtn" class="ghost-button" type="button">示例问题</button>
          </div>

          <div id="answerArea" class="answer-area">
            <p class="empty-state">选择单个 Agent 或全镇群聊，然后输入问题。</p>
          </div>
        </section>

        <section class="panel agents-panel">
          <div class="section-head">
            <div>
              <p class="eyebrow">Agents</p>
              <h2>8 位深访用户</h2>
            </div>
            <span id="agentCount" class="status-pill">0 位</span>
          </div>
          <div id="agentList" class="agent-list"></div>
        </section>
      </main>
    </div>
    <script src="/app.js" type="module"></script>
  </body>
</html>
"""


STYLES_CSS = """:root {
  color-scheme: light;
  --ink: #16201d;
  --muted: #66716d;
  --line: #d9dfdc;
  --panel: #ffffff;
  --soft: #f4f7f5;
  --accent: #137a63;
  --accent-strong: #0d5f4d;
  --danger: #a73832;
  --shadow: 0 16px 45px rgba(28, 42, 37, 0.12);
}

* { box-sizing: border-box; }

body {
  margin: 0;
  background: #edf2ef;
  color: var(--ink);
  font-family: Inter, "Microsoft YaHei", "PingFang SC", "Segoe UI", system-ui, sans-serif;
}

button, input, select, textarea { font: inherit; }
button { cursor: pointer; }

.app-shell { min-height: 100vh; padding: 22px; }

.topbar, .workspace {
  max-width: 1360px;
  margin: 0 auto;
}

.topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 18px;
}

h1, h2, h3, p { margin-top: 0; }
h1 { margin-bottom: 0; font-size: clamp(28px, 4vw, 44px); }

.eyebrow {
  margin-bottom: 6px;
  color: var(--accent-strong);
  font-size: 12px;
  font-weight: 800;
  letter-spacing: 0;
  text-transform: uppercase;
}

.workspace {
  display: grid;
  grid-template-columns: minmax(420px, 1.25fr) minmax(300px, 0.75fr);
  gap: 16px;
  align-items: start;
}

.panel {
  min-width: 0;
  padding: 18px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--panel);
  box-shadow: var(--shadow);
}

.section-head, .chat-controls, .button-row, .segmented, .answer-meta {
  display: flex;
  align-items: center;
  gap: 10px;
}

.section-head { justify-content: space-between; margin-bottom: 16px; }
.chat-controls { flex-wrap: wrap; align-items: end; }
.chat-controls .field { flex: 1 1 180px; min-width: 180px; }

.field { display: grid; gap: 6px; width: 100%; }
.field span { color: var(--muted); font-size: 13px; font-weight: 700; }

select, textarea, input {
  width: 100%;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: #fff;
  color: var(--ink);
  padding: 10px 12px;
}

input[type="range"] { padding: 0; accent-color: var(--accent); }
textarea { min-height: 140px; resize: vertical; }
.question-field { margin: 14px 0; }

.primary-button, .ghost-button, .icon-button, .segment, .status-pill {
  min-height: 38px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: #fff;
  color: var(--ink);
  padding: 0 12px;
}

.primary-button { border-color: var(--accent); background: var(--accent); color: #fff; font-weight: 800; }
.segment.active { border-color: var(--accent); background: #e8f6f1; color: var(--accent-strong); font-weight: 800; }
.icon-button { width: 38px; padding: 0; }

.status-pill {
  display: inline-flex;
  align-items: center;
  border-radius: 999px;
  color: var(--muted);
  font-size: 12px;
}

.status-pill.ready { border-color: rgba(19, 122, 99, 0.35); color: var(--accent-strong); background: #e8f6f1; }
.status-pill.warn { color: #9b5b19; background: #fff5e7; }

.answer-area, .agent-list { display: grid; gap: 12px; }
.agent-list { max-height: 760px; overflow: auto; padding-right: 2px; }

.answer-card, .agent-card, .empty-state, .error-state {
  border: 1px solid var(--line);
  border-radius: 8px;
  background: #fff;
  padding: 14px;
}

.empty-state { border-style: dashed; color: var(--muted); background: #fbfcfb; }
.error-state { border-color: rgba(167, 56, 50, 0.35); color: var(--danger); background: #fff0ef; }

.answer-card p, .agent-card p { color: var(--muted); line-height: 1.7; }
.answer-meta { flex-wrap: wrap; margin: 10px 0; }
.answer-meta span { border: 1px solid var(--line); border-radius: 999px; padding: 4px 8px; color: var(--muted); font-size: 12px; }

.tag-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 10px 0 0;
  padding: 0;
  list-style: none;
}

.tag-list li {
  border: 1px solid var(--line);
  border-radius: 999px;
  padding: 4px 8px;
  color: var(--muted);
  font-size: 12px;
}

.evidence-box { margin-top: 12px; color: var(--muted); }
.evidence-box summary { cursor: pointer; color: var(--accent-strong); font-weight: 700; }

@media (max-width: 900px) {
  .app-shell { padding: 12px; }
  .topbar, .workspace, .section-head { display: grid; grid-template-columns: 1fr; }
}
"""


def scan_bad_text():
    offenders = []
    for path in OUT.rglob("*"):
      if path.is_file() and path.suffix.lower() in {".html", ".js", ".json", ".md", ".css", ".example"}:
        text = path.read_text(encoding="utf-8")
        hits = [pattern for pattern in BAD_PATTERNS if pattern in text]
        if hits:
            offenders.append((path.relative_to(OUT).as_posix(), hits[:5]))
    return offenders


def main():
    if OUT.exists():
        shutil.rmtree(OUT)
    (OUT / "data" / "agents").mkdir(parents=True, exist_ok=True)

    residents = read_json(SRC_DATA / "residents.json")
    evidence = read_json(SRC_DATA / "interview_evidence.json")
    market = read_json(SRC_DATA / "market_knowledge.json")

    agents = [build_agent(resident, evidence) for resident in residents]
    for agent in agents:
        write_json(OUT / "data" / "agents" / f"{agent['agent_id']}.json", agent)
    write_json(OUT / "data" / "market_knowledge.json", market)
    write_json(
        OUT / "data" / "agent_manifest.json",
        {
            "agent_count": len(agents),
            "agents": [
                {
                    "agent_id": agent["agent_id"],
                    "display_name": agent["display_name"],
                    "current_phone_raw": agent["current_phone_raw"],
                    "nonempty_evidence_count": agent["stats"]["nonempty_evidence_count"],
                    "module_count": agent["stats"]["module_count"],
                }
                for agent in agents
            ],
        },
    )

    write_text(OUT / "package.json", PACKAGE_JSON)
    write_text(OUT / "vercel.json", VERCEL_JSON)
    write_text(OUT / ".env.example", ENV_EXAMPLE)
    write_text(OUT / "README.md", README)
    write_text(OUT / "lib" / "agent-core.js", AGENT_CORE_JS)
    write_text(OUT / "api" / "[...path].js", API_JS)
    write_text(OUT / "public" / "index.html", INDEX_HTML)
    write_text(OUT / "public" / "app.js", APP_JS)
    write_text(OUT / "public" / "styles.css", STYLES_CSS)

    offenders = scan_bad_text()
    if offenders:
        raise RuntimeError(f"Mojibake scan failed: {offenders[:10]}")

    print(f"Generated clean package: {OUT}")
    print(f"Agents: {len(agents)}")
    for agent in agents:
        print(f"- {agent['agent_id']}: {agent['stats']['nonempty_evidence_count']} nonempty evidence, {agent['stats']['module_count']} modules")


if __name__ == "__main__":
    main()
