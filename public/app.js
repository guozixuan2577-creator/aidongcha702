const state = {
  activeView: "dashboard",
  manageMode: "user",
  chatMode: "single",
  residents: [],
  overview: null,
  projects: [],
  surveySummary: null,
  selectedResidentIds: new Set(),
  reportSelectedResidentIds: new Set(),
  chatMessages: [],
  conversations: [],
  activeConversationId: "",
  lastReportPayload: null,
  lastOutlinePayload: null,
};

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

const els = {
  appShell: $(".app-shell"),
  sidebarToggle: $("#sidebarToggle"),
  healthBadge: $("#healthBadge"),
  overviewGrid: $("#overviewGrid"),
  surveyInsights: $("#surveyInsights"),
  projectList: $("#projectList"),
  projectCount: $("#projectCount"),
  managementProjectList: $("#managementProjectList"),
  refreshBtn: $("#refreshBtn"),
  residentSelect: $("#residentSelect"),
  residentList: $("#residentList"),
  residentCount: $("#residentCount"),
  participantPanel: $("#townParticipantPanel"),
  participantList: $("#participantList"),
  selectAllResidents: $("#selectAllResidents"),
  includeSurveyPopulation: $("#includeSurveyPopulation"),
  questionInput: $("#questionInput"),
  languageSelect: $("#languageSelect"),
  coverageMode: $("#coverageMode"),
  subjectivityLevel: $("#subjectivityLevel"),
  subjectivityValue: $("#subjectivityValue"),
  answerArea: $("#answerArea"),
  askBtn: $("#askBtn"),
  sampleBtn: $("#sampleBtn"),
  clearChatBtn: $("#clearChatBtn"),
  newChatBtn: $("#newChatBtn"),
  conversationList: $("#conversationList"),
  activeConversationTitle: $("#activeConversationTitle"),
  userImportForm: $("#userImportForm"),
  projectForm: $("#projectForm"),
  importUserType: $("#importUserType"),
  importProjectId: $("#importProjectId"),
  importDisplayName: $("#importDisplayName"),
  importFile: $("#importFile"),
  importMaterialText: $("#importMaterialText"),
  importStatus: $("#importStatus"),
  projectNameInput: $("#projectNameInput"),
  projectDescriptionInput: $("#projectDescriptionInput"),
  projectStatus: $("#projectStatus"),
  outlineTopic: $("#outlineTopic"),
  outlineInfoFile: $("#outlineInfoFile"),
  outlineIntervieweeInfo: $("#outlineIntervieweeInfo"),
  generateOutlineBtn: $("#generateOutlineBtn"),
  exportOutlinePdfBtn: $("#exportOutlinePdfBtn"),
  exportOutlineWordBtn: $("#exportOutlineWordBtn"),
  openOutlineRevisionBtn: $("#openOutlineRevisionBtn"),
  outlineStatus: $("#outlineStatus"),
  outlineResult: $("#outlineResult"),
  outlineRevisionDialog: $("#outlineRevisionDialog"),
  closeOutlineRevisionBtn: $("#closeOutlineRevisionBtn"),
  outlineRevisionInput: $("#outlineRevisionInput"),
  reviseOutlineBtn: $("#reviseOutlineBtn"),
  outlineRevisionStatus: $("#outlineRevisionStatus"),
  residentDialog: $("#residentDialog"),
  closeDetailBtn: $("#closeDetailBtn"),
  detailName: $("#detailName"),
  residentDetail: $("#residentDetail"),
  reportTopic: $("#reportTopic"),
  reportType: $("#reportType"),
  reportUserScope: $("#reportUserScope"),
  includeKnowledgeSource: $("#includeKnowledgeSource"),
  includeSurveySource: $("#includeSurveySource"),
  selectAllReportResidents: $("#selectAllReportResidents"),
  reportResidentList: $("#reportResidentList"),
  generateReportBtn: $("#generateReportBtn"),
  exportReportPdfBtn: $("#exportReportPdfBtn"),
  convergeOriginBtn: $("#convergeOriginBtn"),
  reportStatus: $("#reportStatus"),
  reportResult: $("#reportResult"),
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
  const method = (options.method || "GET").toUpperCase();
  const headers =
    method === "GET"
      ? { ...(options.headers || {}) }
      : {
          "content-type": "application/json",
          ...(options.headers || {}),
        };
  const response = await fetch(path, {
    ...options,
    headers,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.message || data.answer || data.error || "Request failed");
    error.status = response.status;
    error.payload = data;
    throw error;
  }
  return data;
}

function compactText(value, fallback = "鏆傛棤鏄庣‘璇佹嵁") {
  if (Array.isArray(value)) return value.filter(Boolean).slice(0, 6).join(" / ") || fallback;
  return value || fallback;
}

function tags(items, limit = 7) {
  const values = (items || []).filter(Boolean).slice(0, limit);
  if (!values.length) return "";
  return `<ul class="tag-list">${values.map((item) => `<li class="tag">${escapeHtml(item)}</li>`).join("")}</ul>`;
}

function renderMetric(value, label) {
  return `<div class="metric"><strong>${escapeHtml(value)}</strong><span>${escapeHtml(label)}</span></div>`;
}

function formatPercent(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "";
  return `${Math.round(number * 100)}%`;
}

function distributionTags(items, limit = 6) {
  return tags(
    (items || []).slice(0, limit).map((item) => {
      const percent = formatPercent(item.percent);
      return `${item.label} ${item.count}${percent ? ` (${percent})` : ""}`;
    }),
    limit,
  );
}

function renderDashboard() {
  const overview = state.overview || {};
  els.overviewGrid.innerHTML = [
    renderMetric(overview.deep_resident_count || 0, "娣辫灞呮皯"),
    renderMetric(overview.survey_population_count || 0, "闂嵎浜哄彛"),
    renderMetric(overview.research_project_count || 0, "璋冪爺椤圭洰"),
    renderMetric(overview.valid_evidence_count || 0, "鍙敤娣辫璇佹嵁"),
    renderMetric(overview.market_knowledge_count || 0, "甯傚満鐭ヨ瘑"),
    renderMetric(overview.material_totals?.qualitative || 0, "定性素材"),
    renderMetric(overview.material_totals?.quantitative || 0, "瀹氶噺绱犳潗"),
    renderMetric((overview.current_research_rounds || []).join(" / ") || "鏆傛棤", "褰撳墠杞"),
  ].join("");
  renderProjects();
  renderSurveyInsights();
}

function renderProjects() {
  const projects = state.projects || [];
  els.projectCount.textContent = `${projects.length} 项`;
  const html = projects
    .map(
      (project) => `
        <article class="project-card">
          <h3>${escapeHtml(project.project_name || project.project_id)}</h3>
          <p>${escapeHtml(project.description || "鏆傛棤澶囨敞")}</p>
          ${tags([
            `瀹氭€?${project.qualitative_user_count || 0}`,
            `瀹氶噺 ${project.quantitative_user_count || 0}`,
            project.status || "active",
          ])}
        </article>
      `,
    )
    .join("");
  els.projectList.innerHTML = html || `<p class="empty-state">鏆傛棤璋冪爺椤圭洰</p>`;
  els.managementProjectList.innerHTML = html || `<p class="empty-state">鏆傛棤璋冪爺椤圭洰</p>`;
  els.importProjectId.innerHTML = projects
    .map((project) => `<option value="${escapeHtml(project.project_id)}">${escapeHtml(project.project_name || project.project_id)}</option>`)
    .join("");
}

function renderSurveyInsights() {
  const distributions = state.surveySummary?.distributions || state.overview?.survey_distributions || {};
  const blocks = [
    ["鐜扮敤鍝佺墝", distributions.current_brand],
    ["涓嬫棰勭畻", distributions.next_budget_band],
    ["鑰冭檻鍝佺墝", distributions.considered_brands],
    ["鍔熻兘鍋忓ソ", distributions.benefit_priorities],
    ["褰撳墠鐥涚偣", distributions.pain_points],
    ["浜虹兢鏍囩", distributions.segment_tags],
  ];
  els.surveyInsights.innerHTML = blocks
    .map(
      ([title, items]) => `
        <div class="insight-block">
          <h3>${escapeHtml(title)}</h3>
          ${distributionTags(items)}
        </div>
      `,
    )
    .join("");
}

function residentTitle(resident) {
  return String(resident.display_name || resident.respondent_id || "").replace(/\s+/g, " ").trim();
}

function syncSelectAllState() {
  const total = state.residents.length;
  const selected = state.selectedResidentIds.size;
  els.selectAllResidents.checked = total > 0 && selected === total;
  els.selectAllResidents.indeterminate = selected > 0 && selected < total;
}

function renderParticipantList() {
  els.participantList.innerHTML = state.residents
    .map(
      (resident) => `
        <label class="check-row">
          <input class="participant-check" type="checkbox" value="${escapeHtml(resident.respondent_id)}" ${
            state.selectedResidentIds.has(resident.respondent_id) ? "checked" : ""
          } />
          <span>${escapeHtml(residentTitle(resident))}</span>
        </label>
      `,
    )
    .join("");
  syncSelectAllState();
}

function syncReportSelectAllState() {
  const total = state.residents.length;
  const selected = state.reportSelectedResidentIds.size;
  els.selectAllReportResidents.checked = total > 0 && selected === total;
  els.selectAllReportResidents.indeterminate = selected > 0 && selected < total;
}

function renderReportResidentList() {
  els.reportResidentList.innerHTML = state.residents
    .map(
      (resident) => `
        <label class="check-row">
          <input class="report-resident-check" type="checkbox" value="${escapeHtml(resident.respondent_id)}" ${
            state.reportSelectedResidentIds.has(resident.respondent_id) ? "checked" : ""
          } />
          <span>${escapeHtml(residentTitle(resident))}</span>
        </label>
      `,
    )
    .join("");
  syncReportSelectAllState();
}

function renderResidents() {
  els.residentCount.textContent = `${state.residents.length} 人`;
  els.residentSelect.innerHTML = state.residents
    .map((resident) => `<option value="${escapeHtml(resident.respondent_id)}">${escapeHtml(residentTitle(resident))}</option>`)
    .join("");

  els.residentList.innerHTML = state.residents
    .map((resident) => {
      const profile = resident.profile || {};
      const featureText = [
        ...(profile.valued_features || []).slice(0, 3),
        ...(profile.phone_usage_scenario || []).slice(0, 2),
      ].join(" / ");
      return `
        <button class="resident-card" type="button" data-resident-id="${escapeHtml(resident.respondent_id)}">
          <h3>${escapeHtml(residentTitle(resident))}</h3>
          <p>${escapeHtml(resident.current_phone_raw || "褰撳墠鎵嬫満鏈煡")}</p>
          <p>${escapeHtml(featureText || "鏌ョ湅灞呮皯璇︽儏")}</p>
          ${tags([
            profile.occupation_or_role,
            profile.city_or_area,
            profile.price_sensitivity ? `浠锋牸: ${profile.price_sensitivity}` : "",
            `${resident.evidence_count || 0} 条证据`,
          ])}
        </button>
      `;
    })
    .join("");
  renderParticipantList();
  renderReportResidentList();
}

function renderBasis(items) {
  const values = (items || []).filter(Boolean).slice(0, 4);
  if (!values.length) return "";
  return `<ul class="basis-list">${values.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`;
}

function renderSurveyContext(context) {
  if (!context?.highlights?.length) return "";
  return `
    <article class="answer-card">
      <h3>瀹氶噺闂嵎浜哄彛灞?/h3>
      <div class="answer-meta">
        <span class="status-pill ready">${escapeHtml(context.population_count || 0)} 涓?survey-only 灞呮皯</span>
        <span class="status-pill">${escapeHtml(context.evidence_level || "survey_only_aggregate")}</span>
      </div>
      ${renderBasis(context.highlights)}
    </article>
  `;
}

function renderSingleAnswer(payload) {
  return `
    <article class="answer-card">
      <h3>${escapeHtml(payload.answer_title || "灞呮皯鍥炵瓟")}</h3>
      <div class="answer-meta">
        <span class="status-pill ready">${escapeHtml(payload.display_name || payload.resident_id || "灞呮皯")}</span>
        <span class="status-pill">decision: ${escapeHtml(payload.decision || "conditional")}</span>
        <span class="status-pill">relevance: ${escapeHtml(payload.relevance_score ?? "-")}</span>
        <span class="status-pill">confidence: ${escapeHtml(payload.confidence_label || "-")}</span>
        <span class="status-pill">${escapeHtml(payload.coverage_mode || "broad")}</span>
      </div>
      <p>${escapeHtml(payload.answer || "").replaceAll("\n", "<br />")}</p>
      ${renderBasis(payload.supporting_basis)}
    </article>
  `;
}

function renderTownAnswer(payload) {
  const groups = payload.resident_groups || {};
  const groupCards = [
    ["更可能接受", groups.accepted],
    ["鐘硅鲍鎴栨湁鏉′欢", groups.hesitant],
    ["更可能拒绝", groups.rejected],
    ["璇佹嵁涓嶈冻", groups.insufficient],
  ]
    .map(
      ([title, names]) => `
        <div class="insight-block">
          <h3>${escapeHtml(title)}</h3>
          <p>${escapeHtml((names || []).join(" / ") || "无")}</p>
        </div>
      `,
    )
    .join("");
  return `
    ${renderSurveyContext(payload.survey_context)}
    <article class="answer-card">
      <h3>灏忛晣璁胯皥鎽樿</h3>
      <div class="answer-meta">
        <span class="status-pill">宸茶璋?${escapeHtml(payload.selected_resident_count ?? "-")} 涓繁璁垮眳姘?/span>
        <span class="status-pill">${payload.survey_included ? "已包含定量问卷" : "未包含定量问卷"}</span>
      </div>
      <p>${escapeHtml(payload.summary_answer || "鏆傛棤鎽樿").replaceAll("\n", "<br />")}</p>
      <div class="insight-grid">${groupCards}</div>
    </article>
    ${(payload.resident_answers || []).map(renderSingleAnswer).join("")}
  `;
}

function renderModelRequired(payload) {
  return `
    <article class="answer-card">
      <h3>${escapeHtml(payload.answer_title || "闇€瑕侀厤缃ぇ妯″瀷")}</h3>
      <p>${escapeHtml(payload.answer || "请配置大模型 API Key。")}</p>
      ${renderBasis(payload.supporting_basis)}
    </article>
  `;
}

function createConversation(mode = state.chatMode) {
  const id = `chat_${Date.now()}_${Math.random().toString(16).slice(2)}`;
  const dateText = new Date().toLocaleDateString("zh-CN");
  const conversation = {
    id,
    title: "新对话",
    mode,
    created_at: dateText,
    messages: [],
  };
  state.conversations.unshift(conversation);
  state.activeConversationId = id;
  state.chatMessages = conversation.messages;
  renderConversationList();
  renderChatMessages();
}

function activeConversation() {
  return state.conversations.find((item) => item.id === state.activeConversationId) || null;
}

function syncActiveConversation() {
  const conversation = activeConversation();
  if (!conversation) return;
  conversation.messages = state.chatMessages;
  conversation.mode = state.chatMode;
  const firstUserMessage = state.chatMessages.find((message) => message.role === "user")?.text || "";
  if (firstUserMessage) {
    conversation.title = firstUserMessage.length > 16 ? `${firstUserMessage.slice(0, 16)}...` : firstUserMessage;
  }
}

function renderConversationList() {
  if (!state.conversations.length) {
    els.conversationList.innerHTML = `<p class="empty-state">鏆傛棤瀵硅瘽</p>`;
    return;
  }
  els.conversationList.innerHTML = state.conversations
    .map(
      (conversation) => `
        <button class="conversation-item ${conversation.id === state.activeConversationId ? "active" : ""}" type="button" data-conversation-id="${escapeHtml(conversation.id)}">
          <span class="conversation-icon">${conversation.mode === "town" ? "群" : "单"}</span>
          <span>
            <strong>${escapeHtml(conversation.title || "新对话")}</strong>
            <small>${conversation.mode === "town" ? "缇よ亰" : "鍗曡亰"} 路 ${escapeHtml(conversation.created_at || "")}</small>
          </span>
        </button>
      `,
    )
    .join("");
}

function openConversation(conversationId) {
  syncActiveConversation();
  const conversation = state.conversations.find((item) => item.id === conversationId);
  if (!conversation) return;
  state.activeConversationId = conversation.id;
  state.chatMode = conversation.mode || "single";
  state.chatMessages = conversation.messages || [];
  setChatMode(state.chatMode);
  renderConversationList();
  renderChatMessages();
}

function renderChatMessages() {
  const conversation = activeConversation();
  if (els.activeConversationTitle) {
    els.activeConversationTitle.textContent = conversation?.title || "新对话";
  }
  if (!state.chatMessages.length) {
    els.answerArea.innerHTML = `<p class="empty-state">杩欐槸涓€涓彲杩炵画杩介棶鐨勫璇濇銆傝緭鍏ラ棶棰樺悗锛屽悗缁彁闂細鑷姩甯︿笂鍓嶆枃涓婁笅鏂囥€?/p>`;
    return;
  }
  els.answerArea.innerHTML = `
    <div class="conversation-box">
      ${state.chatMessages
        .map(
          (message) => `
            <article class="chat-message ${message.role}">
              <div class="chat-message-label">${message.role === "user" ? "你" : "AI"}</div>
              <div class="chat-message-body">${message.html || escapeHtml(message.text || "").replaceAll("\n", "<br />")}</div>
            </article>
          `,
        )
        .join("")}
    </div>
  `;
  syncActiveConversation();
  renderConversationList();
  els.answerArea.scrollTop = els.answerArea.scrollHeight;
}

function chatContextText() {
  return state.chatMessages
    .slice(-8)
    .map((message) => `${message.role === "user" ? "User" : "Assistant"}: ${message.text || ""}`)
    .join("\n");
}

function renderGeneratedReport(payload) {
  const sources = payload.data_sources || {};
  const sourceTags = [
    payload.report_type_label || payload.report_type,
    sources.user_library ? `用户库 ${sources.selected_resident_count || 0} 人` : "未使用用户库",
    sources.knowledge_library ? "宸查摼鎺ョ煡璇嗗簱" : "鏈摼鎺ョ煡璇嗗簱",
    sources.survey_summary ? "包含问卷汇总" : "未包含问卷汇总",
  ];
  return `
    <article id="printableReport" class="answer-card report-card">
      <h3>${escapeHtml(payload.title || "鐢ㄦ埛娲炲療鎶ュ憡")}</h3>
      ${tags(sourceTags)}
      ${payload.research_topic ? `<p class="report-topic"><strong>璋冪爺涓婚锛?/strong>${escapeHtml(payload.research_topic)}</p>` : ""}
      <p class="report-body">${escapeHtml(payload.report || "").replaceAll("\n", "<br />")}</p>
    </article>
  `;
}

function renderGeneratedOutline(payload) {
  return `
    <article id="printableOutline" class="answer-card outline-card">
      <h3>${escapeHtml(payload.title || "璁胯皥澶х翰")}</h3>
      ${tags([
        payload.interview_topic ? `主题：${payload.interview_topic}` : "",
        payload.generated_at ? `生成时间：${new Date(payload.generated_at).toLocaleString("zh-CN")}` : "",
        payload.revision_instruction ? "宸叉寜淇敼瑕佹眰鐢熸垚" : "鍒濈増澶х翰",
      ])}
      <p class="report-body">${escapeHtml(payload.outline || "").replaceAll("\n", "<br />")}</p>
    </article>
  `;
}

function outlineDocumentHtml(payload) {
  const title = escapeHtml(payload.title || "璁胯皥澶х翰");
  const topic = escapeHtml(payload.interview_topic || "");
  const body = escapeHtml(payload.outline || "").replaceAll("\n", "<br />");
  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${title}</title>
  <style>
    body { font-family: "Microsoft YaHei", Arial, sans-serif; line-height: 1.75; color: #18201d; }
    h1 { font-size: 24px; }
    .meta { color: #626d68; margin-bottom: 20px; }
  </style>
</head>
<body>
  <h1>${title}</h1>
  <p class="meta">访谈主题：${topic}</p>
  <div>${body}</div>
</body>
</html>`;
}

function downloadBlob(filename, content, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function safeFilename(value, fallback) {
  return (value || fallback).replace(/[\\/:*?"<>|]+/g, "_").slice(0, 64);
}

function exportOutlinePdf() {
  if (!state.lastOutlinePayload) return;
  window.print();
}

function exportOutlineWord() {
  if (!state.lastOutlinePayload) return;
  const filename = `${safeFilename(state.lastOutlinePayload.interview_topic, "璁胯皥澶х翰")}.doc`;
  downloadBlob(filename, outlineDocumentHtml(state.lastOutlinePayload), "application/msword;charset=utf-8");
}

async function readOutlineFiles() {
  const files = [...(els.outlineInfoFile.files || [])];
  const chunks = [];
  for (const file of files) {
    chunks.push(`銆?{file.name}銆慭n${await file.text()}`);
  }
  return chunks.join("\n\n");
}

async function syncOutlineFileText() {
  const fileText = await readOutlineFiles();
  if (!fileText) return;
  const currentText = els.outlineIntervieweeInfo.value.trim();
  els.outlineIntervieweeInfo.value = [currentText, fileText].filter(Boolean).join("\n\n");
}

async function generateOutline(revisionInstruction = "") {
  const interviewTopic = els.outlineTopic.value.trim();
  const intervieweeInfo = els.outlineIntervieweeInfo.value.trim();
  if (!interviewTopic) {
    els.outlineResult.innerHTML = `<p class="error-state">璇峰厛濉啓璁胯皥涓婚銆?/p>`;
    return;
  }
  if (!intervieweeInfo) {
    els.outlineResult.innerHTML = `<p class="error-state">璇蜂笂浼犳垨绮樿创璁胯皥瀵硅薄鍩烘湰淇℃伅銆?/p>`;
    return;
  }
  els.generateOutlineBtn.disabled = true;
  els.reviseOutlineBtn.disabled = true;
  els.outlineStatus.textContent = revisionInstruction ? "姝ｅ湪鎸変慨鏀硅姹傞噸鏂扮敓鎴?.." : "姝ｅ湪鐢熸垚璁胯皥澶х翰...";
  els.outlineResult.innerHTML = `<p class="empty-state">姝ｅ湪璇诲彇瀵硅薄淇℃伅銆佽璋堜富棰樸€佹柟娉曡鍜岀煡璇嗗簱锛岀敓鎴愬彲鎵ц璁胯皥澶х翰...</p>`;
  try {
    const payload = await api("/api/generate-interview-outline", {
      method: "POST",
      body: JSON.stringify({
        interview_topic: interviewTopic,
        interviewee_info: intervieweeInfo,
        revision_instruction: revisionInstruction,
      }),
    });
    state.lastOutlinePayload = payload;
    els.outlineResult.innerHTML = renderGeneratedOutline(payload);
    els.exportOutlinePdfBtn.disabled = false;
    els.exportOutlineWordBtn.disabled = false;
    els.openOutlineRevisionBtn.disabled = false;
    els.outlineStatus.textContent = `宸茬敓鎴愶細${payload.generated_at || ""}`;
    if (els.outlineRevisionDialog.open) els.outlineRevisionDialog.close();
  } catch (error) {
    state.lastOutlinePayload = null;
    els.exportOutlinePdfBtn.disabled = true;
    els.exportOutlineWordBtn.disabled = true;
    els.openOutlineRevisionBtn.disabled = true;
    els.outlineStatus.textContent = "鐢熸垚澶辫触";
    els.outlineResult.innerHTML =
      error.status === 428 && error.payload
        ? renderModelRequired(error.payload)
        : `<p class="error-state">${escapeHtml(error.message)}</p>`;
  } finally {
    els.generateOutlineBtn.disabled = false;
    els.reviseOutlineBtn.disabled = false;
    els.outlineRevisionStatus.textContent = "";
  }
}

function exportReportPdf() {
  if (!state.lastReportPayload) return;
  window.print();
}

async function convergeOriginUser() {
  if (!state.lastReportPayload || state.lastReportPayload.report_type !== "target_convergence") {
    els.reportResult.innerHTML += `<p class="error-state">璇峰厛鐢熸垚涓€浠界洰鏍囩敤鎴锋敹鏁涙姤鍛婏紝鍐嶆敹鏁涘師鐐圭敤鎴枫€?/p>`;
    return;
  }
  const researchTopic = els.reportTopic.value.trim() || state.lastReportPayload.research_topic || "";
  const includeUsers = els.reportUserScope.value !== "none";
  const selectedIds = els.reportUserScope.value === "selected" ? selectedReportResidentIds() : [];
  els.convergeOriginBtn.disabled = true;
  els.generateReportBtn.disabled = true;
  els.reportStatus.textContent = "姝ｅ湪鏀舵暃鍘熺偣鐢ㄦ埛...";
  try {
    const payload = await api("/api/generate-report", {
      method: "POST",
      body: JSON.stringify({
        research_topic: researchTopic,
        report_type: "origin_convergence",
        source_report: state.lastReportPayload.report,
        include_users: includeUsers,
        selected_resident_ids: selectedIds,
        include_knowledge: els.includeKnowledgeSource.checked,
        include_survey: els.includeSurveySource.checked,
      }),
    });
    state.lastReportPayload = payload;
    els.reportResult.innerHTML = renderGeneratedReport(payload);
    els.exportReportPdfBtn.disabled = false;
    els.convergeOriginBtn.disabled = true;
    els.reportStatus.textContent = `宸茬敓鎴愶細${payload.generated_at || ""}`;
  } catch (error) {
    els.reportStatus.textContent = "鏀舵暃澶辫触";
    els.reportResult.innerHTML =
      error.status === 428 && error.payload
        ? renderModelRequired(error.payload)
        : `<p class="error-state">${escapeHtml(error.message)}</p>`;
    els.convergeOriginBtn.disabled = state.lastReportPayload?.report_type !== "target_convergence";
  } finally {
    els.generateReportBtn.disabled = false;
  }
}

function selectedReportResidentIds() {
  return [...state.reportSelectedResidentIds];
}

async function generateReport() {
  const researchTopic = els.reportTopic.value.trim();
  const includeUsers = els.reportUserScope.value !== "none";
  const selectedIds = els.reportUserScope.value === "selected" ? selectedReportResidentIds() : [];
  if (!researchTopic) {
    els.reportResult.innerHTML = `<p class="error-state">璇峰厛濉啓璋冪爺涓婚锛屾姤鍛婁細鏍规嵁涓婚鍜屾姤鍛婄被鍨嬩竴璧风敓鎴愩€?/p>`;
    return;
  }
  if (!includeUsers && !els.includeKnowledgeSource.checked && !els.includeSurveySource.checked) {
    els.reportResult.innerHTML = `<p class="error-state">璇疯嚦灏戦€夋嫨涓€涓暟鎹簮锛氱敤鎴峰簱銆佺煡璇嗗簱鎴栭棶鍗锋眹鎬汇€?/p>`;
    return;
  }
  if (els.reportUserScope.value === "selected" && !selectedIds.length) {
    els.reportResult.innerHTML = `<p class="error-state">璇烽€夋嫨鑷冲皯涓€涓敤鎴锋牱鏈紝鎴栨妸鐢ㄦ埛搴撹寖鍥存敼涓衡€滃叏閮ㄦ繁璁跨敤鎴封€濄€?/p>`;
    return;
  }

  els.generateReportBtn.disabled = true;
  els.reportStatus.textContent = "姝ｅ湪鐢熸垚鎶ュ憡...";
  els.reportResult.innerHTML = `<p class="empty-state">姝ｅ湪璇诲彇鐢ㄦ埛搴撱€佺煡璇嗗簱鍜岄棶鍗锋眹鎬伙紝骞剁敓鎴愭姤鍛?..</p>`;
  try {
    const payload = await api("/api/generate-report", {
      method: "POST",
      body: JSON.stringify({
        research_topic: researchTopic,
        report_type: els.reportType.value,
        include_users: includeUsers,
        selected_resident_ids: selectedIds,
        include_knowledge: els.includeKnowledgeSource.checked,
        include_survey: els.includeSurveySource.checked,
      }),
    });
    state.lastReportPayload = payload;
    els.reportResult.innerHTML = renderGeneratedReport(payload);
    els.exportReportPdfBtn.disabled = false;
    els.convergeOriginBtn.disabled = payload.report_type !== "target_convergence";
    els.reportStatus.textContent = `宸茬敓鎴愶細${payload.generated_at || ""}`;
  } catch (error) {
    state.lastReportPayload = null;
    els.exportReportPdfBtn.disabled = true;
    els.convergeOriginBtn.disabled = true;
    els.reportStatus.textContent = "鐢熸垚澶辫触";
    els.reportResult.innerHTML =
      error.status === 428 && error.payload
        ? renderModelRequired(error.payload)
        : `<p class="error-state">${escapeHtml(error.message)}</p>`;
  } finally {
    els.generateReportBtn.disabled = false;
  }
}

function selectedResidentIds() {
  return [...state.selectedResidentIds];
}

async function ask() {
  const question = els.questionInput.value.trim();
  if (!question) {
    state.chatMessages.push({ role: "assistant", text: "请先输入问题。", html: `<p class="error-state">请先输入问题。</p>` });
    renderChatMessages();
    return;
  }
  if (state.chatMode === "town" && !state.selectedResidentIds.size && !els.includeSurveyPopulation.checked) {
    state.chatMessages.push({
      role: "assistant",
      text: "请至少选择一个深访居民，或勾选定量问卷人口层。",
      html: `<p class="error-state">请至少选择一个深访居民，或勾选定量问卷人口层。</p>`,
    });
    renderChatMessages();
    return;
  }
  state.chatMessages.push({ role: "user", text: question });
  const conversationContext = chatContextText();
  renderChatMessages();
  els.askBtn.disabled = true;
  state.chatMessages.push({
    role: "assistant",
    text: "正在读取深访记忆、证据、市场知识和问卷人口层...",
    html: `<p class="empty-state">正在读取深访记忆、证据、市场知识和问卷人口层...</p>`,
  });
  renderChatMessages();
  try {
    const body = {
      question,
      context: conversationContext,
      output_language: els.languageSelect.value,
      coverage_mode: els.coverageMode.value,
      subjectivity_level: Number(els.subjectivityLevel.value || 50),
      debug: false,
    };
    if (state.chatMode === "single") {
      body.respondent_id = els.residentSelect.value;
      const payload = await api("/api/ask-resident", { method: "POST", body: JSON.stringify(body) });
      state.chatMessages.pop();
      state.chatMessages.push({ role: "assistant", text: payload.answer || payload.answer_title || "", html: renderSingleAnswer(payload) });
    } else {
      body.selected_resident_ids = selectedResidentIds();
      body.include_survey = els.includeSurveyPopulation.checked;
      const payload = await api("/api/ask-town", { method: "POST", body: JSON.stringify(body) });
      state.chatMessages.pop();
      state.chatMessages.push({ role: "assistant", text: payload.summary_answer || "", html: renderTownAnswer(payload) });
    }
    renderChatMessages();
    els.questionInput.value = "";
  } catch (error) {
    state.chatMessages.pop();
    state.chatMessages.push({
      role: "assistant",
      text: error.payload?.answer || error.message,
      html:
        error.status === 428 && error.payload
          ? renderModelRequired(error.payload)
          : `<p class="error-state">${escapeHtml(error.message)}</p>`,
    });
    renderChatMessages();
  } finally {
    els.askBtn.disabled = false;
  }
}

async function openResidentDetail(residentId) {
  els.detailName.textContent = "读取中";
  els.residentDetail.innerHTML = `<p class="empty-state">姝ｅ湪璇诲彇灞呮皯璇︽儏...</p>`;
  els.residentDialog.showModal();
  try {
    const detail = await api(`/api/residents/${encodeURIComponent(residentId)}`);
    els.detailName.textContent = detail.display_name || detail.respondent_id;
    els.residentDetail.innerHTML = renderResidentDetail(detail);
  } catch (error) {
    const resident = state.residents.find((item) => item.respondent_id === residentId);
    if (resident) {
      els.detailName.textContent = residentTitle(resident);
      els.residentDetail.innerHTML = renderResidentDetail({
        respondent_id: resident.respondent_id,
        display_name: resident.display_name,
        current_phone_raw: resident.current_phone_raw,
        base_profile: resident.profile || {},
        life_context: resident.profile || {},
        mobile_decision_model: resident.psychological_model || resident.profile || {},
        representative_quotes: resident.representative_quotes || [],
        evidence_coverage: resident.evidence_coverage || {},
      });
      return;
    }
    els.residentDetail.innerHTML = `<p class="error-state">${escapeHtml(error.message || "灞呮皯璇︽儏璇诲彇澶辫触")}</p>`;
  }
}

function textBlock(title, value, full = false) {
  return `
    <div class="detail-block ${full ? "full" : ""}">
      <h3>${escapeHtml(title)}</h3>
      <p>${escapeHtml(compactText(value))}</p>
    </div>
  `;
}

function listText(items, fallback = "暂无明确证据") {
  const values = Array.isArray(items) ? items.filter(Boolean).slice(0, 6) : items ? [items] : [];
  return values.length ? values.join(" / ") : fallback;
}
function renderResidentDetail(detail) {
  const base = detail.base_profile || {};
  const life = detail.life_context || {};
  const decision = detail.mobile_decision_model || {};
  const quotes = detail.representative_quotes || [];
  const identity = [
    base.life_stage,
    base.occupation_or_role,
    base.city_or_area,
    detail.current_phone_raw ? `当前手机：${detail.current_phone_raw}` : "",
  ]
    .filter(Boolean)
    .join(" / ");
  const quoteHtml = quotes
    .slice(0, 3)
    .map(
      (item) => `
        <blockquote>
          ${escapeHtml(item.quote_display_text || item.supporting_quote || item.quote || item)}
          <footer>${escapeHtml(item.citation_label || item.module || "")}</footer>
        </blockquote>
      `,
    )
    .join("");
  return `
    <section class="empathy-profile full">
      <div class="empathy-hero">
        <p class="eyebrow">Empathy Card</p>
        <h3>${escapeHtml(detail.display_name || detail.respondent_id || "用户共情卡")}</h3>
        <p>${escapeHtml(identity || "访谈中没有足够身份信息")}</p>
      </div>
      <div class="empathy-grid">
        <div class="detail-block">
          <h3>我是谁</h3>
          <p>${escapeHtml(identity || "暂无明确身份信息")}</p>
        </div>
        <div class="detail-block">
          <h3>我的生活现实</h3>
          <p>${escapeHtml(life.daily_routine || base.family_context || base.future_goal || "暂无明确生活背景")}</p>
        </div>
        <div class="detail-block">
          <h3>我怎么判断手机</h3>
          <p>${escapeHtml(listText(decision.valued_features || base.valued_features))}</p>
        </div>
        <div class="detail-block">
          <h3>我会被什么影响</h3>
          <p>${escapeHtml(
            [
              decision.price_sensitivity ? `价格敏感：${decision.price_sensitivity}` : "",
              listText(decision.trust_sources || base.trust_sources, ""),
            ]
              .filter(Boolean)
              .join("；") || "暂无明确影响因素",
          )}</p>
        </div>
      </div>
      <div class="detail-block full">
        <h3>代表原话</h3>
        ${quoteHtml || `<p>暂无代表原话</p>`}
      </div>
      <div class="detail-block full">
        <h3>证据边界</h3>
        <p>${escapeHtml(decision.do_not_infer_beyond || base.do_not_infer_beyond || "只基于当前访谈材料判断，不外推未提及经历。")}</p>
      </div>
    </section>
  `;
}
async function readSelectedFiles() {
  const files = [...(els.importFile.files || [])];
  const items = [];
  for (const [index, file] of files.entries()) {
    items.push({
      display_name: file.name.replace(/\.[^.]+$/, "") || `鎵归噺绱犳潗 ${index + 1}`,
      source_filename: file.name,
      material_text: await file.text(),
    });
  }
  return items;
}

async function submitUserImport(event) {
  event.preventDefault();
  els.importStatus.textContent = "正在批量导入并自动处理...";
  try {
    const fileItems = await readSelectedFiles();
    const manualText = els.importMaterialText.value.trim();
    const manualItems = manualText ? [{ display_name: els.importDisplayName.value || "鎵嬪姩杈撳叆绱犳潗", material_text: manualText }] : [];
    const items = [...fileItems, ...manualItems];
    if (!items.length) {
      els.importStatus.textContent = "请上传文件或粘贴素材文本。";
      return;
    }
    const payload = await api("/api/import-user", {
      method: "POST",
      body: JSON.stringify({
        user_type: els.importUserType.value,
        project_id: els.importProjectId.value,
        display_name: els.importDisplayName.value,
        items,
      }),
    });
    els.importStatus.textContent = `已处理 ${payload.imported_count} 条：新增 agent ${payload.qualitative_agents_created} 个，问卷记录 ${payload.survey_records_created} 条`;
    els.userImportForm.reset();
    await loadBasics();
  } catch (error) {
    els.importStatus.textContent = error.message;
  }
}

async function submitProject(event) {
  event.preventDefault();
  els.projectStatus.textContent = "姝ｅ湪鏂板...";
  try {
    const payload = await api("/api/research-projects", {
      method: "POST",
      body: JSON.stringify({
        project_name: els.projectNameInput.value,
        description: els.projectDescriptionInput.value,
      }),
    });
    els.projectStatus.textContent = `已新增 ${payload.project_name}`;
    els.projectForm.reset();
    await loadBasics();
  } catch (error) {
    els.projectStatus.textContent = error.message;
  }
}

function setView(viewName) {
  state.activeView = viewName;
  $$(".nav-item").forEach((button) => button.classList.toggle("active", button.dataset.view === viewName));
  $$(".view").forEach((view) => view.classList.toggle("active", view.id === `${viewName}View`));
}

function setManageMode(mode) {
  state.manageMode = mode;
  $$("[data-manage-mode]").forEach((button) => button.classList.toggle("active", button.dataset.manageMode === mode));
  els.userImportForm.classList.toggle("hidden", mode !== "user");
  els.projectForm.classList.toggle("hidden", mode !== "project");
}

function setChatMode(mode) {
  state.chatMode = mode;
  $$("[data-mode]").forEach((button) => button.classList.toggle("active", button.dataset.mode === mode));
  els.residentSelect.disabled = mode === "town";
  els.participantPanel.classList.toggle("hidden", mode !== "town");
  const conversation = activeConversation();
  if (conversation) conversation.mode = mode;
  renderConversationList();
}

async function loadBasics() {
  const health = await fetch("/api/health").then((response) => response.json());
  els.healthBadge.textContent = health.has_deepseek_key ? "澶фā鍨嬪凡鎺ュ叆" : "澶фā鍨嬫湭鎺ュ叆";
  els.healthBadge.className = `status-pill ${health.has_deepseek_key ? "ready" : "warn"}`;

  const [overview, residents, projects, survey] = await Promise.all([
    api("/api/town-overview"),
    api("/api/residents"),
    api("/api/research-projects"),
    api("/api/survey-summary"),
  ]);
  state.overview = overview;
  state.residents = residents;
  state.projects = projects;
  state.surveySummary = survey;
  state.selectedResidentIds = new Set(residents.map((resident) => resident.respondent_id));
  state.reportSelectedResidentIds = new Set(residents.map((resident) => resident.respondent_id));
  renderDashboard();
  renderResidents();
}

function showLoadError(error) {
  els.overviewGrid.innerHTML = "";
  els.surveyInsights.innerHTML = `<p class="error-state">${escapeHtml(error.message)}</p>`;
  els.residentList.innerHTML = `<p class="error-state">${escapeHtml(error.message)}</p>`;
}

function bindEvents() {
  els.sidebarToggle.addEventListener("click", () => {
    els.appShell.classList.toggle("sidebar-collapsed");
  });
  $$(".nav-item").forEach((button) => button.addEventListener("click", () => setView(button.dataset.view)));
  $$("[data-manage-mode]").forEach((button) => button.addEventListener("click", () => setManageMode(button.dataset.manageMode)));
  $$("[data-mode]").forEach((button) => button.addEventListener("click", () => setChatMode(button.dataset.mode)));
  els.refreshBtn.addEventListener("click", () => loadBasics().catch(showLoadError));
  els.newChatBtn.addEventListener("click", () => createConversation(state.chatMode));
  els.conversationList.addEventListener("click", (event) => {
    const item = event.target.closest("[data-conversation-id]");
    if (item) openConversation(item.dataset.conversationId);
  });
  els.askBtn.addEventListener("click", ask);
  els.clearChatBtn.addEventListener("click", () => {
    state.chatMessages = [];
    syncActiveConversation();
    renderConversationList();
    renderChatMessages();
  });
  els.sampleBtn.addEventListener("click", () => {
    els.questionInput.value = "濡傛灉 HOT70 娑ㄤ环 5000 PKR锛屽嬀閫夌殑娣辫灞呮皯杩樹細涔板悧锛熷畾閲忛棶鍗蜂汉鍙ｅ眰鑳芥彁渚涗粈涔堟敮鎸侊紵";
    els.questionInput.focus();
  });
  els.subjectivityLevel.addEventListener("input", () => {
    els.subjectivityValue.textContent = els.subjectivityLevel.value;
  });
  els.selectAllResidents.addEventListener("change", () => {
    state.selectedResidentIds = els.selectAllResidents.checked
      ? new Set(state.residents.map((resident) => resident.respondent_id))
      : new Set();
    renderParticipantList();
  });
  els.selectAllReportResidents.addEventListener("change", () => {
    state.reportSelectedResidentIds = els.selectAllReportResidents.checked
      ? new Set(state.residents.map((resident) => resident.respondent_id))
      : new Set();
    renderReportResidentList();
  });
  els.participantList.addEventListener("change", (event) => {
    if (!event.target.matches(".participant-check")) return;
    if (event.target.checked) state.selectedResidentIds.add(event.target.value);
    else state.selectedResidentIds.delete(event.target.value);
    syncSelectAllState();
  });
  els.reportResidentList.addEventListener("change", (event) => {
    if (!event.target.matches(".report-resident-check")) return;
    if (event.target.checked) state.reportSelectedResidentIds.add(event.target.value);
    else state.reportSelectedResidentIds.delete(event.target.value);
    syncReportSelectAllState();
  });
  els.generateReportBtn.addEventListener("click", generateReport);
  els.exportReportPdfBtn.addEventListener("click", exportReportPdf);
  els.convergeOriginBtn.addEventListener("click", convergeOriginUser);
  els.outlineInfoFile.addEventListener("change", () => syncOutlineFileText().catch((error) => {
    els.outlineStatus.textContent = error.message || "鏂囦欢璇诲彇澶辫触";
  }));
  els.generateOutlineBtn.addEventListener("click", () => generateOutline());
  els.exportOutlinePdfBtn.addEventListener("click", exportOutlinePdf);
  els.exportOutlineWordBtn.addEventListener("click", exportOutlineWord);
  els.openOutlineRevisionBtn.addEventListener("click", () => {
    els.outlineRevisionInput.value = "";
    els.outlineRevisionStatus.textContent = "";
    els.outlineRevisionDialog.showModal();
    els.outlineRevisionInput.focus();
  });
  els.closeOutlineRevisionBtn.addEventListener("click", () => els.outlineRevisionDialog.close());
  els.reviseOutlineBtn.addEventListener("click", () => {
    const revision = els.outlineRevisionInput.value.trim();
    if (!revision) {
      els.outlineRevisionStatus.textContent = "请写下希望怎么修改。";
      return;
    }
    generateOutline(revision);
  });
  els.userImportForm.addEventListener("submit", submitUserImport);
  els.projectForm.addEventListener("submit", submitProject);
  els.closeDetailBtn.addEventListener("click", () => els.residentDialog.close());
  els.residentList.addEventListener("click", (event) => {
    const card = event.target.closest("[data-resident-id]");
    if (card) openResidentDetail(card.dataset.residentId);
  });
}

bindEvents();
setView("dashboard");
setManageMode("user");
setChatMode("single");
createConversation("single");
loadBasics().catch(showLoadError);









