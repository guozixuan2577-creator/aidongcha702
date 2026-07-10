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
  activeResidentId: "",
  lastReportPayload: null,
  lastOutlinePayload: null,
  outlineAttachments: [],
  outlineIncludeKnowledge: true,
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
  residentDialog: $("#residentDialog"),
  closeDetailBtn: $("#closeDetailBtn"),
  deleteResidentBtn: $("#deleteResidentBtn"),
  detailName: $("#detailName"),
  residentDetail: $("#residentDetail"),
  deleteResidentDialog: $("#deleteResidentDialog"),
  deleteResidentForm: $("#deleteResidentForm"),
  closeDeleteResidentDialogBtn: $("#closeDeleteResidentDialogBtn"),
  deleteResidentPrompt: $("#deleteResidentPrompt"),
  deleteResidentConfirmInput: $("#deleteResidentConfirmInput"),
  confirmDeleteResidentBtn: $("#confirmDeleteResidentBtn"),
  deleteResidentStatus: $("#deleteResidentStatus"),
  openKnowledgeDialogBtn: $("#openKnowledgeDialogBtn"),
  knowledgeDialog: $("#knowledgeDialog"),
  knowledgeForm: $("#knowledgeForm"),
  closeKnowledgeDialogBtn: $("#closeKnowledgeDialogBtn"),
  knowledgeTitleInput: $("#knowledgeTitleInput"),
  knowledgeTagsInput: $("#knowledgeTagsInput"),
  knowledgeTextInput: $("#knowledgeTextInput"),
  knowledgeFileInput: $("#knowledgeFileInput"),
  knowledgeStatus: $("#knowledgeStatus"),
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
  outlineTopic: $("#outlineTopic"),
  outlineProfileText: $("#outlineProfileText"),
  outlineFileInput: $("#outlineFileInput"),
  includeOutlineKnowledge: $("#includeOutlineKnowledge"),
  generateOutlineBtn: $("#generateOutlineBtn"),
  reviseOutlineBtn: $("#reviseOutlineBtn"),
  exportOutlinePdfBtn: $("#exportOutlinePdfBtn"),
  exportOutlineWordBtn: $("#exportOutlineWordBtn"),
  outlineStatus: $("#outlineStatus"),
  outlineResult: $("#outlineResult"),
  outlineRevisionDialog: $("#outlineRevisionDialog"),
  outlineRevisionForm: $("#outlineRevisionForm"),
  closeOutlineRevisionBtn: $("#closeOutlineRevisionBtn"),
  outlineRevisionText: $("#outlineRevisionText"),
  submitOutlineRevisionBtn: $("#submitOutlineRevisionBtn"),
  outlineRevisionStatus: $("#outlineRevisionStatus"),
};

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function renderInlineMarkdown(value) {
  return escapeHtml(value)
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/`([^`]+)`/g, "<code>$1</code>");
}

function isMarkdownTable(lines, index) {
  return (
    index + 1 < lines.length &&
    /^\s*\|.+\|\s*$/.test(lines[index] || "") &&
    /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(lines[index + 1] || "")
  );
}

function renderMarkdownTable(lines, startIndex) {
  const rows = [];
  let index = startIndex;
  while (index < lines.length && /^\s*\|.+\|\s*$/.test(lines[index] || "")) {
    rows.push(
      lines[index]
        .trim()
        .replace(/^\|/, "")
        .replace(/\|$/, "")
        .split("|")
        .map((cell) => cell.trim()),
    );
    index += 1;
  }
  const headers = rows[0] || [];
  const bodyRows = rows.slice(2);
  return {
    nextIndex: index,
    html: `
      <div class="report-table-wrap">
        <table class="report-table">
          <thead><tr>${headers.map((cell) => `<th>${renderInlineMarkdown(cell)}</th>`).join("")}</tr></thead>
          <tbody>
            ${bodyRows
              .map((row) => `<tr>${headers.map((_, cellIndex) => `<td>${renderInlineMarkdown(row[cellIndex] || "")}</td>`).join("")}</tr>`)
              .join("")}
          </tbody>
        </table>
      </div>
    `,
  };
}

function renderMarkdownReport(markdown) {
  const lines = String(markdown || "").replace(/\r\n/g, "\n").split("\n");
  const html = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    const trimmed = line.trim();
    if (!trimmed) {
      index += 1;
      continue;
    }
    if (isMarkdownTable(lines, index)) {
      const table = renderMarkdownTable(lines, index);
      html.push(table.html);
      index = table.nextIndex;
      continue;
    }
    if (trimmed.startsWith("### ")) html.push(`<h4>${renderInlineMarkdown(trimmed.slice(4))}</h4>`);
    else if (trimmed.startsWith("## ")) html.push(`<h3>${renderInlineMarkdown(trimmed.slice(3))}</h3>`);
    else if (trimmed.startsWith("# ")) html.push(`<h2>${renderInlineMarkdown(trimmed.slice(2))}</h2>`);
    else if (/^[-*]\s+/.test(trimmed)) {
      const items = [];
      while (index < lines.length && /^[-*]\s+/.test(lines[index].trim())) {
        items.push(lines[index].trim().replace(/^[-*]\s+/, ""));
        index += 1;
      }
      html.push(`<ul>${items.map((item) => `<li>${renderInlineMarkdown(item)}</li>`).join("")}</ul>`);
      continue;
    } else if (/^\d+\.\s+/.test(trimmed)) {
      const items = [];
      while (index < lines.length && /^\d+\.\s+/.test(lines[index].trim())) {
        items.push(lines[index].trim().replace(/^\d+\.\s+/, ""));
        index += 1;
      }
      html.push(`<ol>${items.map((item) => `<li>${renderInlineMarkdown(item)}</li>`).join("")}</ol>`);
      continue;
    } else if (trimmed.startsWith(">")) html.push(`<blockquote>${renderInlineMarkdown(trimmed.replace(/^>\s?/, ""))}</blockquote>`);
    else html.push(`<p>${renderInlineMarkdown(trimmed)}</p>`);
    index += 1;
  }
  return html.join("");
}

async function api(path, options = {}) {
  const method = (options.method || "GET").toUpperCase();
  const headers = method === "GET" ? { ...(options.headers || {}) } : { "content-type": "application/json", ...(options.headers || {}) };
  const response = await fetch(path, { ...options, headers });
  const rawText = await response.text();
  let data = {};
  try {
    data = rawText ? JSON.parse(rawText) : {};
  } catch {
    data = { message: rawText.slice(0, 240) };
  }
  if (!response.ok) {
    const error = new Error(data.message || data.answer || data.error || `Request failed (${response.status})`);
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

function renderMetric(value, label, tone = "") {
  return `<div class="metric ${tone}"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`;
}

function formatPercent(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "";
  return `${Math.round(number * 100)}%`;
}

function topDistributionItems(items, limit = 5) {
  return (Array.isArray(items) ? items : [])
    .filter((item) => item && item.label)
    .slice(0, limit)
    .map((item) => ({
      label: String(item.label),
      count: Number(item.count || 0),
      percent: Number.isFinite(Number(item.percent)) ? Number(item.percent) : 0,
    }));
}

function donutChart(items) {
  const values = topDistributionItems(items, 5);
  const total = values.reduce((sum, item) => sum + item.count, 0);
  if (!values.length || !total) {
    return `<div class="donut-empty">暂无数据</div>`;
  }
  let offset = 25;
  const palette = ["#147d64", "#496f8f", "#b65f4a", "#a66a16", "#7a668f"];
  const rings = values
    .map((item, index) => {
      const share = Math.max(0, (item.count / total) * 100);
      const dash = `${share} ${100 - share}`;
      const node = `<circle class="donut-segment" r="15.915" cx="20" cy="20" fill="transparent" stroke="${palette[index % palette.length]}" stroke-width="6" stroke-dasharray="${dash}" stroke-dashoffset="${offset}" />`;
      offset -= share;
      return node;
    })
    .join("");
  return `
    <div class="donut-wrap">
      <svg class="donut" viewBox="0 0 40 40" role="img" aria-label="问卷分布饼图">
        <circle r="15.915" cx="20" cy="20" fill="transparent" stroke="#e7ece8" stroke-width="6"></circle>
        ${rings}
      </svg>
      <div class="donut-center"><strong>${total}</strong><span>样本</span></div>
    </div>
  `;
}

function distributionLegend(items) {
  const values = topDistributionItems(items, 5);
  if (!values.length) return `<p class="empty-mini">暂无分布</p>`;
  const total = values.reduce((sum, item) => sum + item.count, 0);
  return `
    <ul class="chart-legend">
      ${values
        .map((item) => {
          const percent = item.percent ? formatPercent(item.percent) : total ? `${Math.round((item.count / total) * 100)}%` : "";
          return `<li><span>${escapeHtml(item.label)}</span><strong>${escapeHtml(item.count)}${percent ? ` · ${escapeHtml(percent)}` : ""}</strong></li>`;
        })
        .join("")}
    </ul>
  `;
}

function renderDashboard() {
  const overview = state.overview || {};
  els.overviewGrid.innerHTML = [
    renderMetric(overview.deep_resident_count || 0, "深访居民", "tone-green"),
    renderMetric(overview.survey_population_count || 0, "问卷人口", "tone-blue"),
    renderMetric(overview.research_project_count || 0, "调研项目", "tone-coral"),
    renderMetric(overview.market_knowledge_count || 0, "知识库条目", "tone-amber"),
    renderMetric(overview.valid_evidence_count || 0, "可用深访证据"),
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
          ${tags([`定性 ${project.qualitative_user_count || 0}`, `定量 ${project.quantitative_user_count || 0}`, project.status || "active"])}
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
  const hasAny = blocks.some(([, items]) => Array.isArray(items) && items.length);
  if (!hasAny) {
    els.surveyInsights.innerHTML = `<p class="empty-state">暂无问卷人口数据。新增定量用户后，这里会自动出现分布图。</p>`;
    return;
  }
  els.surveyInsights.innerHTML = blocks
    .map(
      ([title, items]) => `
        <article class="chart-card">
          <div class="chart-title">
            <h3>${escapeHtml(title)}</h3>
            <span>${escapeHtml(topDistributionItems(items, 5).length)} 类</span>
          </div>
          <div class="chart-body">
            ${donutChart(items)}
            ${distributionLegend(items)}
          </div>
        </article>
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
        ...(profile.tags || resident.tags || []).slice(0, 3),
        ...(profile.valued_features || []).slice(0, 2),
        ...(profile.phone_usage_scenario || []).slice(0, 1),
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
  const conversation = {
    id,
    title: "新对话",
    mode,
    created_at: new Date().toLocaleDateString("zh-CN"),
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
  if (firstUserMessage) conversation.title = firstUserMessage.length > 16 ? `${firstUserMessage.slice(0, 16)}...` : firstUserMessage;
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
  if (els.activeConversationTitle) els.activeConversationTitle.textContent = conversation?.title || "新对话";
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
      <div class="report-body">${renderMarkdownReport(payload.report || "")}</div>
    </article>
  `;
}

function exportReportPdf() {
  if (state.lastReportPayload) window.print();
}

function renderGeneratedOutline(payload) {
  const sources = payload.data_sources || {};
  const sourceTags = [
    "访谈大纲",
    sources.interviewee_profile ? "已包含对象信息" : "未包含对象信息",
    sources.attachment_count ? `附件 ${sources.attachment_count} 个` : "无附件",
    sources.knowledge_library ? `已引用知识库 ${sources.market_knowledge_count || 0} 条` : "未引用知识库",
  ];
  return `
    <article id="printableOutline" class="answer-card report-card">
      <h3>${escapeHtml(payload.title || "访谈大纲")}</h3>
      ${tags(sourceTags)}
      ${payload.interview_topic ? `<p class="report-topic"><strong>访谈主题：</strong>${escapeHtml(payload.interview_topic)}</p>` : ""}
      <div class="report-body">${renderMarkdownReport(payload.outline || "")}</div>
    </article>
  `;
}

async function readOutlineAttachments() {
  const files = [...(els.outlineFileInput.files || [])];
  const attachments = [];
  for (const file of files) {
    attachments.push({
      name: file.name,
      type: file.type || "text/plain",
      size: file.size,
      text: isReadableTextFile(file) ? await file.text() : "",
    });
  }
  state.outlineAttachments = attachments;
  return attachments;
}

async function generateOutlineRequest(overrides = {}) {
  const interviewTopic = overrides.interview_topic || els.outlineTopic.value.trim();
  const intervieweeProfile = els.outlineProfileText.value.trim();
  if (!interviewTopic) {
    els.outlineResult.innerHTML = `<p class="error-state">请先填写访谈主题。</p>`;
    return;
  }
  const attachments = await readOutlineAttachments();
  if (!intervieweeProfile && !attachments.some((item) => item.text)) {
    els.outlineResult.innerHTML = `<p class="error-state">请填写访谈对象基本信息，或上传可读取的文本附件。</p>`;
    return;
  }
  els.generateOutlineBtn.disabled = true;
  els.reviseOutlineBtn.disabled = true;
  els.exportOutlinePdfBtn.disabled = true;
  els.exportOutlineWordBtn.disabled = true;
  els.outlineStatus.textContent = overrides.revision_instruction ? "正在根据修改意见重新生成..." : "正在生成访谈大纲...";
  els.outlineResult.innerHTML = `<p class="empty-state">正在读取对象信息、附件和知识库，并生成访谈大纲...</p>`;
  try {
    state.outlineIncludeKnowledge = els.includeOutlineKnowledge.checked;
    const payload = await api("/api/generate-interview-outline", {
      method: "POST",
      body: JSON.stringify({
        interview_topic: interviewTopic,
        interviewee_profile: intervieweeProfile,
        attachments,
        include_knowledge: state.outlineIncludeKnowledge,
        ...overrides,
      }),
    });
    state.lastOutlinePayload = payload;
    els.outlineResult.innerHTML = renderGeneratedOutline(payload);
    els.reviseOutlineBtn.disabled = false;
    els.exportOutlinePdfBtn.disabled = false;
    els.exportOutlineWordBtn.disabled = false;
    els.outlineStatus.textContent = `已生成：${payload.generated_at || ""}`;
  } catch (error) {
    state.lastOutlinePayload = null;
    els.outlineStatus.textContent = "生成失败";
    els.outlineResult.innerHTML = error.status === 428 && error.payload ? renderModelRequired(error.payload) : `<p class="error-state">${escapeHtml(error.message)}</p>`;
  } finally {
    els.generateOutlineBtn.disabled = false;
  }
}

function generateOutline() {
  return generateOutlineRequest();
}

function openOutlineRevisionDialog() {
  if (!state.lastOutlinePayload) return;
  els.outlineRevisionText.value = "";
  els.outlineRevisionStatus.textContent = "";
  els.outlineRevisionDialog.showModal();
  els.outlineRevisionText.focus();
}

async function submitOutlineRevision(event) {
  event.preventDefault();
  const revisionInstruction = els.outlineRevisionText.value.trim();
  if (!revisionInstruction) {
    els.outlineRevisionStatus.textContent = "请先填写修改要求。";
    return;
  }
  els.submitOutlineRevisionBtn.disabled = true;
  els.outlineRevisionStatus.textContent = "正在重新生成...";
  try {
    els.outlineRevisionDialog.close();
    await generateOutlineRequest({
      previous_outline: state.lastOutlinePayload?.outline || "",
      revision_instruction: revisionInstruction,
    });
  } finally {
    els.submitOutlineRevisionBtn.disabled = false;
    els.outlineRevisionStatus.textContent = "";
  }
}

function exportOutlinePdf() {
  if (state.lastOutlinePayload) window.print();
}

function safeFileName(value, fallback = "interview-outline") {
  const cleaned = String(value || "")
    .trim()
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, "-")
    .slice(0, 80);
  return cleaned || fallback;
}

function exportOutlineWord() {
  const printable = $("#printableOutline");
  if (!state.lastOutlinePayload || !printable) return;
  const styles = `
    body { font-family: "Microsoft YaHei", "PingFang SC", Arial, sans-serif; color: #202420; line-height: 1.75; }
    h3 { font-size: 22px; margin: 0 0 10px; }
    h2 { font-size: 20px; margin: 22px 0 10px; }
    h4 { font-size: 16px; margin: 16px 0 8px; }
    table { width: 100%; border-collapse: collapse; margin: 12px 0; }
    th, td { border: 1px solid #dfe5e0; padding: 8px 10px; vertical-align: top; }
    th { background: #f4f7f5; }
    blockquote { border-left: 4px solid #147d64; padding-left: 12px; color: #68726d; }
    .tag-list { list-style: none; padding: 0; margin: 8px 0; }
    .tag { display: inline-block; border: 1px solid #dfe5e0; border-radius: 12px; padding: 2px 8px; margin-right: 6px; color: #68726d; }
  `;
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>${styles}</style></head><body>${printable.innerHTML}</body></html>`;
  const blob = new Blob(["\ufeff", html], { type: "application/msword;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `${safeFileName(state.lastOutlinePayload.interview_topic)}-访谈大纲.doc`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

async function convergeOriginUser() {
  if (!state.lastReportPayload || state.lastReportPayload.report_type !== "target_convergence") {
    els.reportResult.innerHTML += `<p class="error-state">请先生成一份目标用户收敛报告，再收敛原点用户。</p>`;
    return;
  }
  const researchTopic = els.reportTopic.value.trim() || state.lastReportPayload.research_topic || "";
  await generateReportRequest({
    report_type: "origin_convergence",
    research_topic: researchTopic,
    source_report: state.lastReportPayload.report,
  });
}

function selectedReportResidentIds() {
  return [...state.reportSelectedResidentIds];
}

async function generateReportRequest(overrides = {}) {
  const researchTopic = overrides.research_topic || els.reportTopic.value.trim();
  const includeUsers = els.reportUserScope.value !== "none";
  const selectedIds = els.reportUserScope.value === "selected" ? selectedReportResidentIds() : [];
  if (!researchTopic) {
    els.reportResult.innerHTML = `<p class="error-state">请先填写调研主题。</p>`;
    return;
  }
  if (!includeUsers && !els.includeKnowledgeSource.checked && !els.includeSurveySource.checked) {
    els.reportResult.innerHTML = `<p class="error-state">请至少选择一个数据源：用户库、知识库或问卷汇总。</p>`;
    return;
  }
  if (els.reportUserScope.value === "selected" && !selectedIds.length) {
    els.reportResult.innerHTML = `<p class="error-state">请选择至少一个用户样本。</p>`;
    return;
  }
  els.generateReportBtn.disabled = true;
  els.convergeOriginBtn.disabled = true;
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
        ...overrides,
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
    els.reportResult.innerHTML = error.status === 428 && error.payload ? renderModelRequired(error.payload) : `<p class="error-state">${escapeHtml(error.message)}</p>`;
  } finally {
    els.generateReportBtn.disabled = false;
  }
}

function generateReport() {
  return generateReportRequest();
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
      html: error.status === 428 && error.payload ? renderModelRequired(error.payload) : `<p class="error-state">${escapeHtml(error.message)}</p>`,
    });
    renderChatMessages();
  } finally {
    els.askBtn.disabled = false;
  }
}

async function openResidentDetail(residentId) {
  state.activeResidentId = residentId;
  els.detailName.textContent = "读取中";
  els.residentDetail.innerHTML = `<p class="empty-state">正在读取居民详情...</p>`;
  els.residentDialog.showModal();
  try {
    const detail = await api(`/api/residents/${encodeURIComponent(residentId)}`);
    els.detailName.textContent = detail.display_name || detail.respondent_id;
    els.residentDetail.innerHTML = renderResidentDetail(detail);
  } catch (error) {
    const fallback = state.residents.find((resident) => resident.respondent_id === residentId);
    if (fallback) {
      els.detailName.textContent = fallback.display_name || fallback.respondent_id;
      els.residentDetail.innerHTML = [
        `<p class="error-state">详情接口暂时读取失败，先显示用户库摘要：${escapeHtml(error.message || "Request failed")}</p>`,
        renderResidentDetail({
          respondent_id: fallback.respondent_id,
          display_name: fallback.display_name,
          current_phone_raw: fallback.current_phone_raw,
          base_profile: fallback.profile || {},
          life_context: fallback.profile || {},
          mobile_decision_model: fallback.psychological_model || {},
          representative_quotes: fallback.representative_quotes || [],
          evidence_coverage: fallback.evidence_coverage || {},
          tags: fallback.tags || fallback.profile?.tags || [],
          empathy_card: fallback.empathy_card || null,
        }),
      ].join("");
      return;
    }
    els.residentDetail.innerHTML = `<p class="error-state">${escapeHtml(error.message || "居民详情读取失败")}</p>`;
  }
}

function openDeleteResidentDialog() {
  const residentId = state.activeResidentId;
  if (!residentId) return;
  const resident = state.residents.find((item) => item.respondent_id === residentId);
  const name = residentTitle(resident || { respondent_id: residentId });
  els.deleteResidentPrompt.textContent = `将从知识库中永久删除“${name}”。删除后，对话、报告和用户列表都不会再使用该用户。`;
  els.deleteResidentConfirmInput.value = "";
  els.confirmDeleteResidentBtn.disabled = true;
  els.deleteResidentStatus.textContent = "";
  els.deleteResidentDialog.showModal();
  els.deleteResidentConfirmInput.focus();
}

async function deleteActiveResident(event) {
  event.preventDefault();
  const residentId = state.activeResidentId;
  if (!residentId) return;
  if (els.deleteResidentConfirmInput.value.trim() !== "确认删除") {
    els.deleteResidentStatus.textContent = "请输入：确认删除";
    return;
  }
  els.confirmDeleteResidentBtn.disabled = true;
  els.deleteResidentStatus.textContent = "正在删除...";
  try {
    await api(`/api/residents/${encodeURIComponent(residentId)}`, {
      method: "DELETE",
      body: JSON.stringify({ confirmation: "确认删除" }),
    });
    state.selectedResidentIds.delete(residentId);
    state.reportSelectedResidentIds.delete(residentId);
    state.activeResidentId = "";
    els.deleteResidentDialog.close();
    els.residentDialog.close();
    await loadBasics();
  } catch (error) {
    els.deleteResidentStatus.textContent = error.message;
    els.confirmDeleteResidentBtn.disabled = els.deleteResidentConfirmInput.value.trim() !== "确认删除";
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

function renderResidentDetailLegacy(detail) {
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

function renderListBlock(title, values = []) {
  const items = (values || []).filter(Boolean).slice(0, 8);
  if (!items.length) return "";
  return `
    <div class="detail-block">
      <h3>${escapeHtml(title)}</h3>
      <ul class="empathy-list">${items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>
    </div>
  `;
}

function renderEvaluationFactors(items = []) {
  const rows = (items || []).filter(Boolean).slice(0, 8);
  if (!rows.length) return "";
  return `
    <div class="detail-block full">
      <h3>关注主题 / 诉求点 / 评估因子</h3>
      <div class="empathy-table">
        <div>关注主题</div><div>诉求点</div><div>评估因子</div>
        ${rows
          .map(
            (item) => `
              <div>${escapeHtml(item.topic || "")}</div>
              <div>${escapeHtml(item.need || "")}</div>
              <div>${escapeHtml(item.factor || "")}</div>
            `,
          )
          .join("")}
      </div>
    </div>
  `;
}

function renderEmpathyCard(card, detail) {
  if (!card) return "";
  const profile = card.basic_profile || {};
  const views = card.views || {};
  const journey = card.purchase_journey || {};
  const decision = card.decision_mode || {};
  const concerns = card.concerns || {};
  return `
    <section class="empathy-card detail-block full">
      <div class="empathy-head">
        <div>
          <p class="eyebrow">Empathy Card</p>
          <h3>${escapeHtml(card.snapshot?.one_sentence_summary || detail.display_name || "用户共情卡")}</h3>
        </div>
        ${tags([...(detail.tags || []).slice(0, 5), card.snapshot?.confidence ? `置信度: ${card.snapshot.confidence}` : ""])}
      </div>
      <p class="quote-line">${escapeHtml(card.snapshot?.classic_quote || "访谈未提及")}</p>
    </section>
    ${textBlock("共情基础画像", [
      profile.birth_decade,
      profile.growth_place,
      profile.family_background,
      profile.education,
      profile.living_place,
      profile.occupation_social_circle,
      profile.income,
      profile.elder_child_status,
      profile.house_car_status,
    ].filter(Boolean).join(" / "))}
    ${textBlock("消费观 / 科技观 / 品牌观", [views.consumption_view, views.technology_view, views.brand_view].filter(Boolean).join("\n"))}
    ${textBlock("购买路径关键触点", [
      journey.learn ? `了解: ${journey.learn}` : "",
      journey.attract ? `吸引: ${journey.attract}` : "",
      journey.ask ? `询问: ${journey.ask}` : "",
      journey.buy ? `购买: ${journey.buy}` : "",
      journey.advocate ? `拥护: ${journey.advocate}` : "",
    ].filter(Boolean).join("\n"), true)}
    ${textBlock("购机决策模式", [
      decision.dominant ? `主导模式: ${decision.dominant}` : "",
      ...(decision.options || []).map((item) => `相关模式: ${item}`),
      decision.explanation,
    ].filter(Boolean).join("\n"))}
    ${textBlock("手机意味着什么", card.phone_meaning)}
    ${renderListBlock("关注主题", concerns.themes || [])}
    ${renderListBlock("诉求点", concerns.needs || [])}
    ${renderEvaluationFactors(concerns.evaluation_factors || [])}
    ${textBlock("证据引用", (card.evidence_refs || []).map((item) => `${item.claim || "判断"}: ${item.evidence || ""}`).join("\n"), true)}
  `;
}

function renderResidentDetail(detail) {
  const base = detail.base_profile || {};
  const life = detail.life_context || {};
  const decision = detail.mobile_decision_model || {};
  const quotes = detail.representative_quotes || [];
  return [
    renderEmpathyCard(detail.empathy_card, detail),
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
  ].filter(Boolean).join("");
}

function isReadableTextFile(file) {
  const name = file.name.toLowerCase();
  return (
    file.type.startsWith("text/") ||
    ["application/json", "application/csv"].includes(file.type) ||
    [".txt", ".md", ".csv", ".json"].some((suffix) => name.endsWith(suffix))
  );
}

function isAudioFile(file) {
  const name = file.name.toLowerCase();
  return file.type.startsWith("audio/") || file.type === "video/mp4" || [".mp3", ".m4a", ".wav", ".webm", ".ogg", ".mp4"].some((suffix) => name.endsWith(suffix));
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error || new Error("File read failed"));
    reader.readAsDataURL(file);
  });
}

async function readSelectedFiles() {
  const files = [...(els.importFile.files || [])];
  const items = [];
  for (const [index, file] of files.entries()) {
    items.push({
      display_name: file.name.replace(/\.[^.]+$/, "") || `批量素材 ${index + 1}`,
      source_filename: file.name,
      material_text: isReadableTextFile(file) ? await file.text() : "",
    });
  }
  return items;
}

async function readSelectedFilesWithAudio() {
  const files = [...(els.importFile.files || [])];
  const items = [];
  for (const [index, file] of files.entries()) {
    const item = {
      display_name: file.name.replace(/\.[^.]+$/, "") || `Imported material ${index + 1}`,
      source_filename: file.name,
      material_text: isReadableTextFile(file) ? await file.text() : "",
    };
    if (isAudioFile(file)) {
      item.audio_attachment = {
        name: file.name,
        type: file.type || "application/octet-stream",
        size: file.size,
        data_url: await readFileAsDataUrl(file),
      };
    }
    items.push(item);
  }
  return items;
}

async function readKnowledgeAttachments() {
  const files = [...(els.knowledgeFileInput.files || [])];
  const attachments = [];
  for (const file of files) {
    attachments.push({
      name: file.name,
      type: file.type || "application/octet-stream",
      size: file.size,
      text: isReadableTextFile(file) ? await file.text() : "",
    });
  }
  return attachments;
}

async function submitUserImport(event) {
  event.preventDefault();
  els.importStatus.textContent = "正在批量导入并自动处理...";
  try {
    const fileItems = await readSelectedFilesWithAudio();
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

async function submitKnowledge(event) {
  event.preventDefault();
  els.knowledgeStatus.textContent = "正在保存到知识库...";
  try {
    const attachments = await readKnowledgeAttachments();
    const payload = await api("/api/knowledge-import", {
      method: "POST",
      body: JSON.stringify({
        title: els.knowledgeTitleInput.value,
        text: els.knowledgeTextInput.value,
        tags: els.knowledgeTagsInput.value,
        attachments,
      }),
    });
    els.knowledgeStatus.textContent = `已保存 ${payload.imported_count} 条知识`;
    els.knowledgeForm.reset();
    await loadBasics();
  } catch (error) {
    els.knowledgeStatus.textContent = error.message;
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
  els.sidebarToggle.addEventListener("click", () => els.appShell.classList.toggle("sidebar-collapsed"));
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
    state.selectedResidentIds = els.selectAllResidents.checked ? new Set(state.residents.map((resident) => resident.respondent_id)) : new Set();
    renderParticipantList();
  });
  els.selectAllReportResidents.addEventListener("change", () => {
    state.reportSelectedResidentIds = els.selectAllReportResidents.checked ? new Set(state.residents.map((resident) => resident.respondent_id)) : new Set();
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
  els.generateOutlineBtn.addEventListener("click", generateOutline);
  els.reviseOutlineBtn.addEventListener("click", openOutlineRevisionDialog);
  els.exportOutlinePdfBtn.addEventListener("click", exportOutlinePdf);
  els.exportOutlineWordBtn.addEventListener("click", exportOutlineWord);
  els.closeOutlineRevisionBtn.addEventListener("click", () => els.outlineRevisionDialog.close());
  els.outlineRevisionForm.addEventListener("submit", submitOutlineRevision);
  els.userImportForm.addEventListener("submit", submitUserImport);
  els.projectForm.addEventListener("submit", submitProject);
  els.openKnowledgeDialogBtn.addEventListener("click", () => {
    els.knowledgeStatus.textContent = "";
    els.knowledgeDialog.showModal();
  });
  els.closeKnowledgeDialogBtn.addEventListener("click", () => els.knowledgeDialog.close());
  els.knowledgeForm.addEventListener("submit", submitKnowledge);
  els.closeDetailBtn.addEventListener("click", () => els.residentDialog.close());
  els.deleteResidentBtn.addEventListener("click", openDeleteResidentDialog);
  els.closeDeleteResidentDialogBtn.addEventListener("click", () => els.deleteResidentDialog.close());
  els.deleteResidentConfirmInput.addEventListener("input", () => {
    els.confirmDeleteResidentBtn.disabled = els.deleteResidentConfirmInput.value.trim() !== "确认删除";
  });
  els.deleteResidentForm.addEventListener("submit", deleteActiveResident);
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
