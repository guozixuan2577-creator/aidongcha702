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

function compactText(value, fallback = "暂无明确证据") {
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
    renderMetric(overview.deep_resident_count || 0, "深访居民"),
    renderMetric(overview.survey_population_count || 0, "问卷人口"),
    renderMetric(overview.research_project_count || 0, "调研项目"),
    renderMetric(overview.valid_evidence_count || 0, "可用深访证据"),
    renderMetric(overview.market_knowledge_count || 0, "市场知识"),
    renderMetric(overview.material_totals?.qualitative || 0, "定性素材"),
    renderMetric(overview.material_totals?.quantitative || 0, "定量素材"),
    renderMetric((overview.current_research_rounds || []).join(" / ") || "暂无", "当前轮次"),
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
          <p>${escapeHtml(project.description || "暂无备注")}</p>
          ${tags([
            `定性 ${project.qualitative_user_count || 0}`,
            `定量 ${project.quantitative_user_count || 0}`,
            project.status || "active",
          ])}
        </article>
      `,
    )
    .join("");
  els.projectList.innerHTML = html || `<p class="empty-state">暂无调研项目</p>`;
  els.managementProjectList.innerHTML = html || `<p class="empty-state">暂无调研项目</p>`;
  els.importProjectId.innerHTML = projects
    .map((project) => `<option value="${escapeHtml(project.project_id)}">${escapeHtml(project.project_name || project.project_id)}</option>`)
    .join("");
}

function renderSurveyInsights() {
  const distributions = state.surveySummary?.distributions || state.overview?.survey_distributions || {};
  const blocks = [
    ["现用品牌", distributions.current_brand],
    ["下次预算", distributions.next_budget_band],
    ["考虑品牌", distributions.considered_brands],
    ["功能偏好", distributions.benefit_priorities],
    ["当前痛点", distributions.pain_points],
    ["人群标签", distributions.segment_tags],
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
          <p>${escapeHtml(resident.current_phone_raw || "当前手机未知")}</p>
          <p>${escapeHtml(featureText || "查看居民详情")}</p>
          ${tags([
            profile.occupation_or_role,
            profile.city_or_area,
            profile.price_sensitivity ? `价格: ${profile.price_sensitivity}` : "",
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
      <h3>定量问卷人口层</h3>
      <div class="answer-meta">
        <span class="status-pill ready">${escapeHtml(context.population_count || 0)} 个 survey-only 居民</span>
        <span class="status-pill">${escapeHtml(context.evidence_level || "survey_only_aggregate")}</span>
      </div>
      ${renderBasis(context.highlights)}
    </article>
  `;
}

function renderSingleAnswer(payload) {
  return `
    <article class="answer-card">
      <h3>${escapeHtml(payload.answer_title || "居民回答")}</h3>
      <div class="answer-meta">
        <span class="status-pill ready">${escapeHtml(payload.display_name || payload.resident_id || "居民")}</span>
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
    ["犹豫或有条件", groups.hesitant],
    ["更可能拒绝", groups.rejected],
    ["证据不足", groups.insufficient],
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
      <h3>小镇访谈摘要</h3>
      <div class="answer-meta">
        <span class="status-pill">已访谈 ${escapeHtml(payload.selected_resident_count ?? "-")} 个深访居民</span>
        <span class="status-pill">${payload.survey_included ? "已包含定量问卷" : "未包含定量问卷"}</span>
      </div>
      <p>${escapeHtml(payload.summary_answer || "暂无摘要").replaceAll("\n", "<br />")}</p>
      <div class="insight-grid">${groupCards}</div>
    </article>
    ${(payload.resident_answers || []).map(renderSingleAnswer).join("")}
  `;
}

function renderModelRequired(payload) {
  return `
    <article class="answer-card">
      <h3>${escapeHtml(payload.answer_title || "需要配置大模型")}</h3>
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
    els.conversationList.innerHTML = `<p class="empty-state">暂无对话</p>`;
    return;
  }
  els.conversationList.innerHTML = state.conversations
    .map(
      (conversation) => `
        <button class="conversation-item ${conversation.id === state.activeConversationId ? "active" : ""}" type="button" data-conversation-id="${escapeHtml(conversation.id)}">
          <span class="conversation-icon">${conversation.mode === "town" ? "群" : "单"}</span>
          <span>
            <strong>${escapeHtml(conversation.title || "新对话")}</strong>
            <small>${conversation.mode === "town" ? "群聊" : "单聊"} · ${escapeHtml(conversation.created_at || "")}</small>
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
    els.answerArea.innerHTML = `<p class="empty-state">这是一个可连续追问的对话框。输入问题后，后续提问会自动带上前文上下文。</p>`;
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
  els.answerArea.scrollIntoView({ block: "end", behavior: "smooth" });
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
    sources.knowledge_library ? "已链接知识库" : "未链接知识库",
    sources.survey_summary ? "包含问卷汇总" : "未包含问卷汇总",
  ];
  return `
    <article id="printableReport" class="answer-card report-card">
      <h3>${escapeHtml(payload.title || "用户洞察报告")}</h3>
      ${tags(sourceTags)}
      ${payload.research_topic ? `<p class="report-topic"><strong>调研主题：</strong>${escapeHtml(payload.research_topic)}</p>` : ""}
      <p class="report-body">${escapeHtml(payload.report || "").replaceAll("\n", "<br />")}</p>
    </article>
  `;
}

function renderGeneratedOutline(payload) {
  return `
    <article id="printableOutline" class="answer-card outline-card">
      <h3>${escapeHtml(payload.title || "访谈大纲")}</h3>
      ${tags([
        payload.interview_topic ? `主题：${payload.interview_topic}` : "",
        payload.generated_at ? `生成时间：${new Date(payload.generated_at).toLocaleString("zh-CN")}` : "",
        payload.revision_instruction ? "已按修改要求生成" : "初版大纲",
      ])}
      <p class="report-body">${escapeHtml(payload.outline || "").replaceAll("\n", "<br />")}</p>
    </article>
  `;
}

function outlineDocumentHtml(payload) {
  const title = escapeHtml(payload.title || "访谈大纲");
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
  const filename = `${safeFilename(state.lastOutlinePayload.interview_topic, "访谈大纲")}.doc`;
  downloadBlob(filename, outlineDocumentHtml(state.lastOutlinePayload), "application/msword;charset=utf-8");
}

async function readOutlineFiles() {
  const files = [...(els.outlineInfoFile.files || [])];
  const chunks = [];
  for (const file of files) {
    chunks.push(`【${file.name}】\n${await file.text()}`);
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
    els.outlineResult.innerHTML = `<p class="error-state">请先填写访谈主题。</p>`;
    return;
  }
  if (!intervieweeInfo) {
    els.outlineResult.innerHTML = `<p class="error-state">请上传或粘贴访谈对象基本信息。</p>`;
    return;
  }
  els.generateOutlineBtn.disabled = true;
  els.reviseOutlineBtn.disabled = true;
  els.outlineStatus.textContent = revisionInstruction ? "正在按修改要求重新生成..." : "正在生成访谈大纲...";
  els.outlineResult.innerHTML = `<p class="empty-state">正在读取对象信息、访谈主题、方法论和知识库，生成可执行访谈大纲...</p>`;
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
    els.outlineStatus.textContent = `已生成：${payload.generated_at || ""}`;
    if (els.outlineRevisionDialog.open) els.outlineRevisionDialog.close();
  } catch (error) {
    state.lastOutlinePayload = null;
    els.exportOutlinePdfBtn.disabled = true;
    els.exportOutlineWordBtn.disabled = true;
    els.openOutlineRevisionBtn.disabled = true;
    els.outlineStatus.textContent = "生成失败";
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
    els.reportResult.innerHTML += `<p class="error-state">请先生成一份目标用户收敛报告，再收敛原点用户。</p>`;
    return;
  }
  const researchTopic = els.reportTopic.value.trim() || state.lastReportPayload.research_topic || "";
  const includeUsers = els.reportUserScope.value !== "none";
  const selectedIds = els.reportUserScope.value === "selected" ? selectedReportResidentIds() : [];
  els.convergeOriginBtn.disabled = true;
  els.generateReportBtn.disabled = true;
  els.reportStatus.textContent = "正在收敛原点用户...";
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
    els.reportStatus.textContent = `已生成：${payload.generated_at || ""}`;
  } catch (error) {
    els.reportStatus.textContent = "收敛失败";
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
    els.reportResult.innerHTML = `<p class="error-state">请先填写调研主题，报告会根据主题和报告类型一起生成。</p>`;
    return;
  }
  if (!includeUsers && !els.includeKnowledgeSource.checked && !els.includeSurveySource.checked) {
    els.reportResult.innerHTML = `<p class="error-state">请至少选择一个数据源：用户库、知识库或问卷汇总。</p>`;
    return;
  }
  if (els.reportUserScope.value === "selected" && !selectedIds.length) {
    els.reportResult.innerHTML = `<p class="error-state">请选择至少一个用户样本，或把用户库范围改为“全部深访用户”。</p>`;
    return;
  }

  els.generateReportBtn.disabled = true;
  els.reportStatus.textContent = "正在生成报告...";
  els.reportResult.innerHTML = `<p class="empty-state">正在读取用户库、知识库和问卷汇总，并生成报告...</p>`;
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
    els.reportStatus.textContent = `已生成：${payload.generated_at || ""}`;
  } catch (error) {
    state.lastReportPayload = null;
    els.exportReportPdfBtn.disabled = true;
    els.convergeOriginBtn.disabled = true;
    els.reportStatus.textContent = "生成失败";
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
  els.residentDetail.innerHTML = `<p class="empty-state">正在读取居民详情...</p>`;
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
    els.residentDetail.innerHTML = `<p class="error-state">${escapeHtml(error.message || "居民详情读取失败")}</p>`;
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

function renderResidentDetail(detail) {
  const base = detail.base_profile || {};
  const life = detail.life_context || {};
  const decision = detail.mobile_decision_model || {};
  const quotes = detail.representative_quotes || [];
  return [
    textBlock("基础画像", [base.occupation_or_role, base.city_or_area, detail.current_phone_raw].filter(Boolean).join(" / ")),
    textBlock("生活背景", life.daily_routine || base.family_context || base.future_goal),
    textBlock("购机判断", [
      ...(decision.valued_features || []),
      decision.price_sensitivity ? `价格敏感: ${decision.price_sensitivity}` : "",
      ...(decision.trust_sources || []).map((item) => `信任来源: ${item}`),
    ]),
    textBlock("代表性证据", quotes.map((item) => item.quote_display_text || item.supporting_quote || item.quote || item).slice(0, 4), true),
    textBlock("证据覆盖", JSON.stringify(detail.evidence_coverage || {}, null, 2), true),
    textBlock("不要推断超过", decision.do_not_infer_beyond || base.do_not_infer_beyond, true),
  ].join("");
}

async function readSelectedFiles() {
  const files = [...(els.importFile.files || [])];
  const items = [];
  for (const [index, file] of files.entries()) {
    items.push({
      display_name: file.name.replace(/\.[^.]+$/, "") || `批量素材 ${index + 1}`,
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
    const manualItems = manualText ? [{ display_name: els.importDisplayName.value || "手动输入素材", material_text: manualText }] : [];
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
  els.projectStatus.textContent = "正在新增...";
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
  els.healthBadge.textContent = health.has_deepseek_key ? "大模型已接入" : "大模型未接入";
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
    els.questionInput.value = "如果 HOT70 涨价 5000 PKR，勾选的深访居民还会买吗？定量问卷人口层能提供什么支持？";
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
    els.outlineStatus.textContent = error.message || "文件读取失败";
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
