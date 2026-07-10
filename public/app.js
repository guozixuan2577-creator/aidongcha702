const state = {
  residents: [],
  overview: null,
  mode: "single",
};

const $ = (selector) => document.querySelector(selector);

const els = {
  healthBadge: $("#healthBadge"),
  overviewGrid: $("#overviewGrid"),
  overviewInsights: $("#overviewInsights"),
  residentSelect: $("#residentSelect"),
  residentList: $("#residentList"),
  residentCount: $("#residentCount"),
  questionInput: $("#questionInput"),
  languageSelect: $("#languageSelect"),
  coverageMode: $("#coverageMode"),
  subjectivityLevel: $("#subjectivityLevel"),
  subjectivityValue: $("#subjectivityValue"),
  answerArea: $("#answerArea"),
  askBtn: $("#askBtn"),
  sampleBtn: $("#sampleBtn"),
  refreshBtn: $("#refreshBtn"),
  uploadInput: $("#uploadInput"),
  uploadBtn: $("#uploadBtn"),
  uploadStatus: $("#uploadStatus"),
  residentDialog: $("#residentDialog"),
  closeDetailBtn: $("#closeDetailBtn"),
  detailName: $("#detailName"),
  residentDetail: $("#residentDetail"),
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
    const error = new Error(data.message || data.answer || data.error || "Request failed");
    error.payload = data;
    error.status = response.status;
    throw error;
  }
  return data;
}

function compactText(value, fallback = "No clear evidence yet") {
  if (Array.isArray(value)) return value.filter(Boolean).slice(0, 6).join(" / ") || fallback;
  return value || fallback;
}

function tags(items, limit = 6) {
  const values = (Array.isArray(items) ? items : [items]).filter(Boolean).slice(0, limit);
  if (!values.length) return "";
  return `<ul class="tag-list">${values.map((item) => `<li class="tag">${escapeHtml(item)}</li>`).join("")}</ul>`;
}

function renderMetric(value, label) {
  return `<div class="metric"><strong>${escapeHtml(value)}</strong><span>${escapeHtml(label)}</span></div>`;
}

function renderOverview() {
  const overview = state.overview;
  if (!overview) return;
  els.overviewGrid.innerHTML = [
    renderMetric(overview.resident_count, "Residents"),
    renderMetric(overview.valid_evidence_count, "Interview evidence"),
    renderMetric(overview.market_knowledge_count, "Market chunks"),
    renderMetric(overview.price_sensitivity?.high || 0, "High price sensitivity"),
  ].join("");

  const blocks = [
    ["Phone brands", overview.phone_brand_distribution],
    ["Identity / work", overview.identity_distribution],
    ["Usage scenarios", overview.top_usage_scenarios],
    ["Valued features", overview.top_valued_features],
  ];

  els.overviewInsights.innerHTML = [
    ...blocks.map(([title, items]) => `
      <div class="insight-block">
        <h3>${escapeHtml(title)}</h3>
        ${tags((items || []).map((item) => `${item.label} ${item.count}`), 8)}
      </div>
    `),
    `
      <div class="insight-block">
        <h3>Common ground</h3>
        <p>${escapeHtml((overview.commonalities || []).join(" "))}</p>
      </div>
    `,
    `
      <div class="insight-block">
        <h3>Differences</h3>
        <p>${escapeHtml((overview.differences || []).join(" "))}</p>
      </div>
    `,
  ].join("");
}

function residentTitle(resident) {
  return String(resident.display_name || resident.respondent_id || "").replace(/\s+/g, " ").trim();
}

function renderResidents() {
  els.residentCount.textContent = `${state.residents.length} people`;
  els.residentSelect.innerHTML = state.residents
    .map((resident) => `<option value="${escapeHtml(resident.respondent_id)}">${escapeHtml(residentTitle(resident))}</option>`)
    .join("");

  els.residentList.innerHTML = state.residents
    .map((resident) => {
      const profile = resident.profile || {};
      const tagValues = [
        profile.occupation_or_role,
        profile.city_or_area,
        profile.price_sensitivity ? `price: ${profile.price_sensitivity}` : "",
        `${resident.evidence_count || 0} evidence`,
      ].filter(Boolean);
      const featureText = [
        ...(profile.valued_features || []).slice(0, 3),
        ...(profile.phone_usage_scenario || []).slice(0, 2),
      ].join(" / ");
      return `
        <button class="resident-card" type="button" data-resident-id="${escapeHtml(resident.respondent_id)}">
          <h3>${escapeHtml(residentTitle(resident))}</h3>
          <p>${escapeHtml(resident.current_phone_raw || "Current phone unknown")}</p>
          <p>${escapeHtml(featureText || "Open resident profile")}</p>
          ${tags(tagValues, 5)}
          <span class="card-actions">
            <span class="mini-action" data-action="empathy">共情卡</span>
            <span class="mini-action" data-action="detail">详情</span>
          </span>
        </button>
      `;
    })
    .join("");
}

function renderBasis(items) {
  const values = (items || []).filter(Boolean).slice(0, 4);
  if (!values.length) return "";
  return `<ul class="basis-list">${values.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`;
}

function renderSingleAnswer(payload) {
  return `
    <article class="answer-card">
      <h3>${escapeHtml(payload.answer_title || "Resident answer")}</h3>
      <div class="answer-meta">
        <span class="status-pill ready">${escapeHtml(payload.display_name || payload.resident_id || "Resident")}</span>
        <span class="status-pill">decision: ${escapeHtml(payload.decision || "conditional")}</span>
        <span class="status-pill">relevance: ${escapeHtml(payload.relevance_score ?? "-")}</span>
        <span class="status-pill">confidence: ${escapeHtml(payload.confidence_label || "-")}</span>
        <span class="status-pill">${escapeHtml(payload.coverage_mode || "broad")}</span>
        <span class="status-pill">${escapeHtml(payload.style_profile?.label || "balanced")}</span>
      </div>
      <p>${escapeHtml(payload.answer || "").replaceAll("\n", "<br />")}</p>
      ${renderBasis(payload.supporting_basis)}
    </article>
  `;
}

function renderTownAnswer(payload) {
  const groups = payload.resident_groups || {};
  const groupCards = [
    ["Accepted", groups.accepted],
    ["Hesitant / conditional", groups.hesitant],
    ["Rejected", groups.rejected],
    ["Insufficient evidence", groups.insufficient],
  ]
    .map(
      ([title, names]) => `
        <div class="insight-block">
          <h3>${escapeHtml(title)}</h3>
          <p>${escapeHtml((names || []).join(" / ") || "None")}</p>
        </div>
      `,
    )
    .join("");
  return `
    <article class="answer-card">
      <h3>Town summary</h3>
      <p>${escapeHtml(payload.summary_answer || "No summary yet").replaceAll("\n", "<br />")}</p>
      <div class="insight-grid">${groupCards}</div>
    </article>
    ${(payload.resident_answers || []).map(renderSingleAnswer).join("")}
  `;
}

function renderModelRequired(payload) {
  return `
    <article class="answer-card">
      <h3>${escapeHtml(payload.answer_title || "DeepSeek required")}</h3>
      <p>${escapeHtml(payload.answer || "Please configure DEEPSEEK_API_KEY in Vercel environment variables.")}</p>
      ${renderBasis(payload.supporting_basis)}
    </article>
  `;
}

async function loadBasics() {
  const health = await fetch("/api/health").then((response) => response.json());
  els.healthBadge.textContent = health.has_deepseek_key ? "DeepSeek connected" : "DeepSeek not configured";
  els.healthBadge.className = `status-pill ${health.has_deepseek_key ? "ready" : "warn"}`;

  const [overview, residents] = await Promise.all([api("/api/town-overview"), api("/api/residents")]);
  state.overview = overview;
  state.residents = residents;
  renderOverview();
  renderResidents();
}

async function ask() {
  const question = els.questionInput.value.trim();
  if (!question) {
    els.answerArea.innerHTML = `<p class="error-state">Please enter a question first.</p>`;
    return;
  }
  els.askBtn.disabled = true;
  els.answerArea.classList.add("loading");
  els.answerArea.innerHTML = `<p class="empty-state">Residents are reading full interview memory, evidence, and market context...</p>`;
  try {
    const body = {
      question,
      output_language: els.languageSelect.value,
      coverage_mode: els.coverageMode?.value || "broad",
      subjectivity_level: Number(els.subjectivityLevel?.value || 50),
      debug: false,
    };
    if (state.mode === "single") {
      body.respondent_id = els.residentSelect.value;
      const payload = await api("/api/ask-resident", {
        method: "POST",
        body: JSON.stringify(body),
      });
      els.answerArea.innerHTML = renderSingleAnswer(payload);
    } else {
      const payload = await api("/api/ask-town", {
        method: "POST",
        body: JSON.stringify(body),
      });
      els.answerArea.innerHTML = renderTownAnswer(payload);
    }
  } catch (error) {
    if (error.status === 428 && error.payload) {
      els.answerArea.innerHTML = renderModelRequired(error.payload);
    } else {
      els.answerArea.innerHTML = `<p class="error-state">${escapeHtml(error.message)}</p>`;
    }
  } finally {
    els.askBtn.disabled = false;
    els.answerArea.classList.remove("loading");
  }
}

async function openResidentDetail(residentId) {
  els.detailName.textContent = "Loading";
  els.residentDetail.innerHTML = `<p class="empty-state">Reading resident detail...</p>`;
  els.residentDialog.showModal();
  try {
    const detail = await api(`/api/residents/${encodeURIComponent(residentId)}`);
    els.detailName.textContent = detail.display_name || detail.respondent_id;
    els.residentDetail.innerHTML = renderResidentDetail(detail);
  } catch (error) {
    els.residentDetail.innerHTML = `<p class="error-state">${escapeHtml(error.message)}</p>`;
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
  const overlay = detail.pakistan_context_overlay || [];
  const quotes = detail.representative_quotes || [];
  return [
    textBlock("Base profile", [base.occupation_or_role, base.city_or_area, detail.current_phone_raw].filter(Boolean).join(" / ")),
    textBlock("Life context", life.daily_routine || base.family_context || base.future_goal),
    textBlock("Phone decision logic", [
      ...(decision.valued_features || []),
      decision.price_sensitivity ? `price sensitivity: ${decision.price_sensitivity}` : "",
      ...(decision.trust_sources || []).map((item) => `trust: ${item}`),
    ]),
    textBlock(
      "Pakistan context overlay",
      overlay.map((item) => `${item.dimension || "context"}: ${item.reason || ""}`).filter(Boolean),
    ),
    textBlock("Representative quotes", quotes.map((item) => item.quote_display_text || item.supporting_quote || item.quote || item).slice(0, 4), true),
    textBlock("Evidence coverage", JSON.stringify(detail.evidence_coverage || {}, null, 2), true),
    textBlock("Do not infer beyond", decision.do_not_infer_beyond || base.do_not_infer_beyond, true),
  ].join("");
}

function listText(items, fallback = "暂无明确证据") {
  const values = Array.isArray(items) ? items.filter(Boolean).slice(0, 5) : items ? [items] : [];
  return values.length ? values.join(" / ") : fallback;
}

async function makeEmpathyCard(residentId) {
  els.answerArea.innerHTML = `<p class="empty-state">正在生成共情卡...</p>`;
  try {
    const detail = await api(`/api/residents/${encodeURIComponent(residentId)}`);
    const base = detail.base_profile || {};
    const life = detail.life_context || {};
    const decision = detail.mobile_decision_model || {};
    const quote = (detail.representative_quotes || [])[0];
    const identity = [
      base.occupation_or_role || base.life_stage,
      base.city_or_area,
      detail.current_phone_raw ? `现在用 ${detail.current_phone_raw}` : "",
    ]
      .filter(Boolean)
      .join(" / ");
    els.answerArea.innerHTML = `
      <article class="answer-card empathy-card">
        <h3>${escapeHtml(detail.display_name || "居民共情卡")}</h3>
        <div class="answer-meta">
          <span class="status-pill ready">共情卡</span>
          <span class="status-pill">${escapeHtml(identity || "profile")}</span>
        </div>
        <div class="empathy-grid">
          <div><h3>我是谁</h3><p>${escapeHtml(identity || "访谈中没有足够身份信息")}</p></div>
          <div><h3>我的生活现实</h3><p>${escapeHtml(life.daily_routine || base.family_context || "暂无明确日常生活证据")}</p></div>
          <div><h3>我怎么判断手机</h3><p>${escapeHtml(listText(decision.valued_features || base.valued_features))}</p></div>
          <div><h3>我会被什么影响</h3><p>${escapeHtml([
            decision.price_sensitivity ? `价格敏感：${decision.price_sensitivity}` : "",
            listText(decision.trust_sources || base.trust_sources, ""),
          ].filter(Boolean).join("；") || "暂无明确影响因素")}</p></div>
        </div>
        ${quote ? `<blockquote>${escapeHtml(quote.quote || quote.quote_display_text || quote.supporting_quote)}<footer>${escapeHtml(quote.citation_label || "")}</footer></blockquote>` : ""}
      </article>
    `;
  } catch (error) {
    els.answerArea.innerHTML = `<p class="error-state">${escapeHtml(error.message)}</p>`;
  }
}

async function uploadFiles() {
  const files = [...(els.uploadInput?.files || [])];
  if (!files.length) {
    els.uploadStatus.textContent = "请先选择 Word / Excel / PDF 文件";
    return;
  }
  const form = new FormData();
  for (const file of files) form.append("files", file);
  els.uploadBtn.disabled = true;
  els.uploadStatus.textContent = "正在上传...";
  try {
    const response = await fetch("/api/uploads", { method: "POST", body: form });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.message || payload.error || "上传失败");
    const saved = (payload.files || []).filter((file) => file.status === "saved").length;
    const rejected = (payload.files || []).filter((file) => file.status === "rejected").length;
    els.uploadStatus.textContent = `已上传 ${saved} 个文件${rejected ? `，拒绝 ${rejected} 个不支持文件` : ""}`;
    els.uploadInput.value = "";
  } catch (error) {
    els.uploadStatus.textContent = error.message;
  } finally {
    els.uploadBtn.disabled = false;
  }
}

function setMode(mode) {
  state.mode = mode;
  document.querySelectorAll(".segment").forEach((button) => {
    button.classList.toggle("active", button.dataset.mode === mode);
  });
  els.residentSelect.disabled = mode === "town";
}

function bindEvents() {
  document.querySelectorAll(".segment").forEach((button) => {
    button.addEventListener("click", () => setMode(button.dataset.mode));
  });
  els.askBtn.addEventListener("click", ask);
  els.subjectivityLevel?.addEventListener("input", () => {
    els.subjectivityValue.textContent = els.subjectivityLevel.value;
  });
  els.sampleBtn.addEventListener("click", () => {
    els.questionInput.value = "如果 HOT 70 Pro 涨价 5000 PKR，哪些居民还会买？为什么？";
    els.questionInput.focus();
  });
  els.refreshBtn.addEventListener("click", () => loadBasics().catch(showLoadError));
  els.uploadBtn?.addEventListener("click", uploadFiles);
  els.closeDetailBtn.addEventListener("click", () => els.residentDialog.close());
  els.residentList.addEventListener("click", (event) => {
    const card = event.target.closest("[data-resident-id]");
    if (!card) return;
    const action = event.target.closest("[data-action]")?.dataset.action || "empathy";
    if (action === "detail") openResidentDetail(card.dataset.residentId);
    else makeEmpathyCard(card.dataset.residentId);
  });
}

function showLoadError(error) {
  els.overviewGrid.innerHTML = "";
  els.overviewInsights.innerHTML = `<p class="error-state">${escapeHtml(error.message)}</p>`;
  els.residentList.innerHTML = `<p class="error-state">${escapeHtml(error.message)}</p>`;
}

bindEvents();
setMode("single");
loadBasics().catch(showLoadError);
