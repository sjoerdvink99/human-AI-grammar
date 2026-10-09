// System X frontend. Names follow the design identifiers:
// scan, local/hpf/cell_recommendations, recommendation_ranks, verbal_explanations,
// selected_local / selected_hpf / selected_cell / selected_next_hpf,
// local_view / hpf_view / cell_view, mitosis_judgment, evidence_request, evidence_card,
// recommendation_settings, criteria.
"use strict";

const $ = (s) => document.querySelector(s);
const COLORS = { local: "#e07b00", hpf: "#1f7fd1", cell: "#d1206b",
  mitotic: "#1d8a4e", not_mitotic: "#8a8a8a", unsure: "#c89400" };

const S = {
  caseId: null, data: null, scan: null, defaults: null,
  view: "scan",                  // scan | local (local_view) | hpf (hpf_view)
  selectedLocal: null, selectedHpf: null, selectedCell: null,
  evidenceRequest: null, viewRect: null, viewScale: 1, criteriaSort: null,
};

// ---------- data helpers ----------
const recs = () => S.data.recommendations[S.data.active_version];
const rankOf = (level, id) => recs().ranks.find((r) => r.level === level && r.id === id);
const byRank = (level) => [...recs()[level]].sort((a, b) => rankOf(level, a.id).rank - rankOf(level, b.id).rank);
function explanationOf(level, id) {
  const e = S.data.verbal_explanations.find((x) => x.level === level && x.id === id);
  if (!e) return S.data.active_version === "1" ? "" : null;   // null = no explanation for this v2 item
  return e.text;
}
const judgmentOf = (cellId) => (S.data.judgments || {})[cellId]?.judgment;
const findRec = (level, id) => recs()[level].find((r) => r.id === id);

async function api(path, opts = {}) {
  const r = await fetch(path, opts);
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || r.statusText);
  return r.json();
}

// ---------- case loading & process 1 progress ----------
async function refreshCaseList() {
  const list = await api("/api/cases");
  const sel = $("#case-select");
  sel.innerHTML = '<option value="">— cases —</option>' +
    list.map((c) => `<option value="${c.id}">${esc(c.name || c.id)} (${c.status})</option>`).join("");
  if (S.caseId) sel.value = S.caseId;
}

async function openCase(id) {
  S.caseId = id; S.data = null;
  Object.assign(S, { view: "scan", selectedLocal: null, selectedHpf: null, selectedCell: null, evidenceRequest: null });
  history.replaceState(null, "", "#" + id);
  await poll();
}

async function poll() {
  const id = S.caseId;
  const d = await api(`/api/cases/${id}`);
  if (id !== S.caseId) return;
  const st = $("#status");
  st.classList.toggle("error", d.status === "error");
  if (d.status !== "done") {
    st.classList.remove("hidden");
    $("#main").classList.add("hidden"); $("#empty").classList.add("hidden");
    $("#status-stage").textContent = d.status === "error" ? `Analysis failed: ${d.error}` : `Analysing — ${d.stage || "queued"}`;
    $("#status-pct").textContent = d.status === "error" ? "" : `${d.progress || 0}%`;
    $("#status-bar").style.width = `${d.progress || 0}%`;
    if (d.status === "error") {
      $("#status-stage").insertAdjacentHTML("beforeend", ' <button id="rerun" class="btn secondary">Retry</button>');
      $("#rerun").onclick = async () => { await api(`/api/cases/${id}/rerun`, { method: "POST" }); poll(); };
      return;
    }
    setTimeout(poll, 1500);
    return;
  }
  st.classList.add("hidden");
  S.data = d;
  const w = d.warnings || [];
  $("#warnings").classList.toggle("hidden", !w.length);
  $("#warnings").textContent = w.length ? `${w.length} model warning(s): ` + w.slice(0, 5).join(" · ") : "";
  if (!S.scan || S.scan.dataset.case !== id) {
    S.scan = await loadImage(`/api/cases/${id}/scan.png`);
    S.scan.dataset.case = id;
  }
  $("#main").classList.remove("hidden"); $("#empty").classList.add("hidden");
  refreshCaseList();
  renderAll();
}

function loadImage(src) {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
}

// ---------- rendering ----------
function renderAll() {
  renderOverview(); renderLists(); renderCriteria(); renderSettings(); renderView(); renderCell(); renderTally();
}

function renderOverview() {
  const c = $("#overview"), img = S.scan;
  const w = c.clientWidth || 316, h = Math.round(w * img.height / img.width);
  const dpr = devicePixelRatio || 1;
  c.width = w * dpr; c.height = h * dpr; c.style.height = h + "px";
  const g = c.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.drawImage(img, 0, 0, w, h);
  const f = w / img.width;
  for (const L of recs().local) {
    const r = rankOf("local", L.id).rank, on = S.selectedLocal === L.id;
    g.strokeStyle = COLORS.local; g.lineWidth = on ? 3 : 1.5;
    g.strokeRect(L.x * f, L.y * f, L.w * f, L.h * f);
    label(g, `${r}`, L.x * f + 3, L.y * f + 3, COLORS.local);
  }
  if (S.view === "hpf" && S.selectedHpf) {
    const H = findRec("hpf", S.selectedHpf);
    if (H) { g.strokeStyle = COLORS.hpf; g.lineWidth = 2; g.strokeRect(H.x * f, H.y * f, H.w * f, H.h * f); }
  }
}

function label(g, text, x, y, color) {
  g.font = "bold 12px system-ui"; const w = g.measureText(text).width + 8;
  g.fillStyle = color; g.fillRect(x, y, w, 16);
  g.fillStyle = "#fff"; g.fillText(text, x + 4, y + 12);
}

function scoreBar(score, color) {
  return `<div class="scorebar"><div style="width:${Math.round(score * 100)}%;background:${color}"></div></div>`;
}

function whyHtml(level, id) {
  const t = explanationOf(level, id);
  if (t === null) return `<div class="why"><span class="stale">No explanation: recommended only under custom settings.</span></div>`;
  if (!t) return "";
  const stale = S.data.active_version !== "1" ? ' <span class="stale">(explanation from default settings)</span>' : "";
  return `<div class="why">${esc(t)}${stale}</div>`;
}

function renderLists() {
  const v2 = S.data.active_version !== "1";
  $("#version-note").classList.toggle("hidden", !v2);
  $("#version-note").textContent = v2 ? "Custom recommendation settings are active (version 2). Reset in Settings to return to the defaults." : "";

  $("#list-local").innerHTML = byRank("local").map((L) => {
    const r = rankOf("local", L.id);
    return `<li data-level="local" data-id="${L.id}" class="${S.selectedLocal === L.id ? "active" : ""}">
      <div class="rec-head"><span class="rank">#${r.rank}</span>${scoreBar(L.score, COLORS.local)}<span>${L.score.toFixed(2)}</span></div>
      ${whyHtml("local", L.id)}</li>`;
  }).join("") || "<li class='note'>No regions.</li>";

  $("#list-hpf").innerHTML = byRank("hpf").map((H) => {
    const r = rankOf("hpf", H.id);
    return `<li data-level="hpf" data-id="${H.id}" class="${S.selectedHpf === H.id ? "active" : ""}">
      <div class="rec-head"><span class="rank">#${r.rank}</span><span>${H.id}</span>${scoreBar(H.score, COLORS.hpf)}<span>${H.score.toFixed(2)}</span></div>
      ${S.selectedHpf === H.id ? whyHtml("hpf", H.id) : ""}</li>`;
  }).join("") || "<li class='note'>No fields.</li>";

  $("#list-cell").innerHTML = byRank("cell").map((C) => {
    const r = rankOf("cell", C.id), j = judgmentOf(C.id);
    return `<li data-level="cell" data-id="${C.id}" class="${S.selectedCell === C.id ? "active" : ""}">
      <div class="rec-head"><span class="rank">#${r.rank}</span><span>${C.tile_id}</span>${scoreBar(C.score, COLORS.cell)}<span>${C.score.toFixed(2)}</span>
      ${j ? `<span class="badge ${j}">${j.replace("_", " ")}</span>` : ""}</div></li>`;
  }).join("") || "<li class='note'>No candidates above the threshold.</li>";
}

function renderCriteria() {
  const { columns, rows } = S.data.criteria;
  const hpfIds = new Set(recs().hpf.map((h) => h.id));
  let sorted = [...rows];
  if (S.criteriaSort) {
    const { col, dir } = S.criteriaSort;
    sorted.sort((a, b) => ((a[col] ?? -1) > (b[col] ?? -1) ? 1 : -1) * dir);
  }
  const cols = columns.filter((c) => !["x", "y", "w", "h"].includes(c));
  $("#criteria-table").innerHTML =
    `<thead><tr>${cols.map((c) => `<th data-col="${c}">${c.replace(/_/g, " ")}</th>`).join("")}</tr></thead>` +
    `<tbody>${sorted.map((r) => `<tr class="${hpfIds.has(r.tile_id) ? "clickable" : ""}" data-id="${r.tile_id}">` +
      cols.map((c) => `<td>${r[c] == null ? "—" : typeof r[c] === "number" && !Number.isInteger(r[c]) ? r[c].toFixed(2) : r[c]}</td>`).join("") +
      "</tr>").join("")}</tbody>`;
}

const SETTING_LABELS = {
  weight_mitosis: ["Weight: mitotic activity", "0–10"],
  weight_proliferation: ["Weight: proliferation", "0–10"],
  weight_cellularity: ["Weight: cell density", "0–10"],
  mitosis_threshold: ["Mitosis score threshold", "candidates below are not recommended"],
  region_size: ["Region size (fields per side)", "1–6"],
  n_regions: ["Number of regions", ""],
  n_hpf: ["Number of top fields", "plus all fields inside recommended regions"],
  max_cells: ["Max cells recommended", ""],
};

function renderSettings() {
  const cur = recs().settings;
  $("#settings-form").innerHTML = Object.entries(SETTING_LABELS).map(([k, [lab, hint]]) => {
    const step = k.startsWith("weight") || k === "mitosis_threshold" ? "0.05" : "1";
    return `<label>${lab}<input name="${k}" type="number" step="${step}" value="${cur[k]}" required></label>${hint ? `<span class="hint">${hint}</span>` : ""}`;
  }).join("") + `<div class="row"><button type="submit">Apply</button><button type="button" id="reset-settings" class="secondary">Reset to defaults</button></div>
  <p class="note" id="settings-msg">Active: version ${S.data.active_version} (${S.data.active_version === "1" ? "default settings" : "custom settings"}).</p>`;
  $("#reset-settings").onclick = () => applySettings({});
}

// ---------- [tool translate]: scan / local_view / hpf_view on the main canvas ----------
function renderView() {
  const crumbs = [`<a data-go="scan">Scan</a>`];
  let rect, explanation = "";
  if (S.view === "scan") {
    rect = { x: 0, y: 0, w: S.scan.width, h: S.scan.height };
  } else if (S.view === "local") {
    const L = findRec("local", S.selectedLocal);
    rect = pad(L, 0.04);
    crumbs.push(`<a data-go="local">Region #${rankOf("local", L.id).rank}</a>`);
    explanation = explanationOf("local", L.id);
  } else {
    const H = findRec("hpf", S.selectedHpf);
    rect = pad(H, 0.02);
    const L = S.selectedLocal && findRec("local", S.selectedLocal);
    if (L) crumbs.push(`<a data-go="local">Region #${rankOf("local", L.id).rank}</a>`);
    crumbs.push(`<a data-go="hpf">Field ${H.id} (#${rankOf("hpf", H.id).rank})</a>`);
    explanation = explanationOf("hpf", H.id);
  }
  $("#breadcrumb").innerHTML = crumbs.join('<span class="sep">›</span>');
  if (explanation && S.data.active_version !== "1") explanation += " (explanation from default settings)";
  $("#view-explanation").textContent = explanation || (S.view === "scan" ? "Click a recommended region (orange) to open it." : "");
  $("#hpf-nav").classList.toggle("hidden", S.view !== "hpf");
  if (S.view === "hpf") {
    const order = byRank("hpf"), i = order.findIndex((h) => h.id === S.selectedHpf);
    $("#hpf-pos").textContent = `${i + 1} / ${order.length}`;
    $("#prev-hpf").disabled = i <= 0; $("#next-hpf").disabled = i >= order.length - 1;
  }
  drawView(rect);
}

function pad(r, f) {
  const px = r.w * f, py = r.h * f;
  return { x: r.x - px, y: r.y - py, w: r.w + 2 * px, h: r.h + 2 * py };
}

function drawView(rect) {
  const c = $("#viewer"), wrap = c.parentElement;
  const W = wrap.clientWidth, H = wrap.clientHeight || 500;
  const s = Math.min(W / rect.w, H / rect.h);
  const cw = Math.round(rect.w * s), ch = Math.round(rect.h * s), dpr = devicePixelRatio || 1;
  c.width = cw * dpr; c.height = ch * dpr; c.style.width = cw + "px"; c.style.height = ch + "px";
  const g = c.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.imageSmoothingEnabled = s < 2;
  g.fillStyle = "#2a2730"; g.fillRect(0, 0, cw, ch);
  g.drawImage(S.scan, rect.x, rect.y, rect.w, rect.h, 0, 0, cw, ch);
  S.viewRect = rect; S.viewScale = s;
  const X = (x) => (x - rect.x) * s, Y = (y) => (y - rect.y) * s;

  if (S.view === "scan") {
    for (const L of recs().local) {
      g.strokeStyle = COLORS.local; g.lineWidth = 2.5; g.strokeRect(X(L.x), Y(L.y), L.w * s, L.h * s);
      label(g, `Region #${rankOf("local", L.id).rank}`, X(L.x) + 4, Y(L.y) + 4, COLORS.local);
    }
  } else if (S.view === "local") {
    const L = findRec("local", S.selectedLocal);
    g.strokeStyle = COLORS.local; g.setLineDash([6, 4]); g.lineWidth = 1.5; g.strokeRect(X(L.x), Y(L.y), L.w * s, L.h * s); g.setLineDash([]);
    for (const Hh of recs().hpf) {
      const inside = Hh.x >= L.x && Hh.y >= L.y && Hh.x + Hh.w <= L.x + L.w && Hh.y + Hh.h <= L.y + L.h;
      if (!inside) continue;
      g.strokeStyle = COLORS.hpf; g.lineWidth = 2; g.strokeRect(X(Hh.x) + 2, Y(Hh.y) + 2, Hh.w * s - 4, Hh.h * s - 4);
      label(g, `Field #${rankOf("hpf", Hh.id).rank} · ${Hh.score.toFixed(2)}`, X(Hh.x) + 6, Y(Hh.y) + 6, COLORS.hpf);
    }
  } else {
    const Hh = findRec("hpf", S.selectedHpf);
    g.strokeStyle = COLORS.hpf; g.lineWidth = 1.5; g.strokeRect(X(Hh.x), Y(Hh.y), Hh.w * s, Hh.h * s);
    for (const C of recs().cell) {
      if (C.tile_id !== Hh.id) continue;
      const j = judgmentOf(C.id), col = j ? COLORS[j] : COLORS.cell, on = C.id === S.selectedCell;
      g.strokeStyle = col; g.lineWidth = on ? 4 : 2.5;
      g.beginPath(); g.arc(X(C.x), Y(C.y), Math.max(12, 22 * s), 0, 2 * Math.PI); g.stroke();
      label(g, `${rankOf("cell", C.id).rank}`, X(C.x) + Math.max(12, 22 * s) - 2, Y(C.y) - Math.max(12, 22 * s) - 6, col);
    }
  }
}

function hitTest(ev) {
  const r = $("#viewer").getBoundingClientRect();
  const x = S.viewRect.x + (ev.clientX - r.left) / S.viewScale;
  const y = S.viewRect.y + (ev.clientY - r.top) / S.viewScale;
  const inRect = (R) => x >= R.x && x <= R.x + R.w && y >= R.y && y <= R.y + R.h;
  if (S.view === "scan") return { level: "local", rec: recs().local.find(inRect) };
  if (S.view === "local") return { level: "hpf", rec: recs().hpf.find((h) => inRect(h)) };
  const rad = Math.max(12, 22 * S.viewScale) / S.viewScale * 1.4;
  const cands = recs().cell.filter((c) => c.tile_id === S.selectedHpf)
    .map((c) => ({ c, d: Math.hypot(c.x - x, c.y - y) })).filter((o) => o.d <= rad).sort((a, b) => a.d - b.d);
  return { level: "cell", rec: cands[0]?.c };
}

// ---------- human select steps ----------
function selectLocal(id) {           // process 2: [human select] -> selected_local -> [tool translate] -> local_view
  Object.assign(S, { selectedLocal: id, selectedHpf: null, view: "local" });
  renderAll();
}
function selectHpf(id) {             // process 2 / 6: selected_hpf / selected_next_hpf -> hpf_view
  const H = findRec("hpf", id); if (!H) return;
  Object.assign(S, { selectedHpf: id, view: "hpf" });
  if (H.region_id) S.selectedLocal = H.region_id;
  if (S.selectedCell && findRec("cell", S.selectedCell)?.tile_id !== id) { S.selectedCell = null; S.evidenceRequest = null; }
  renderAll();
}
function selectCell(id) {            // process 3: [human select] -> selected_cell -> [tool translate] -> cell_view
  const C = findRec("cell", id); if (!C) return;
  if (S.selectedHpf !== C.tile_id && findRec("hpf", C.tile_id)) { S.selectedHpf = C.tile_id; S.view = "hpf"; const H = findRec("hpf", C.tile_id); if (H.region_id) S.selectedLocal = H.region_id; }
  S.selectedCell = id; S.evidenceRequest = null;
  renderAll();
}
function stepHpf(delta) {            // process 6: next / previous recommended field by rank
  const order = byRank("hpf"), i = order.findIndex((h) => h.id === S.selectedHpf);
  const next = order[i + delta]; if (next) selectHpf(next.id);
}

// ---------- cell_view, mitosis_judgment, evidence ----------
function renderCell() {
  const C = S.selectedCell && findRec("cell", S.selectedCell);
  $("#cell-panel").classList.toggle("hidden", !C);
  $("#cell-empty").classList.toggle("hidden", !!C);
  if (!C) return;
  const c = $("#cell-view"), g = c.getContext("2d"), half = 48;
  g.imageSmoothingEnabled = true;
  g.fillStyle = "#222"; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(S.scan, C.x - half, C.y - half, 2 * half, 2 * half, 0, 0, c.width, c.height);
  g.strokeStyle = "rgba(255,255,255,.8)"; g.lineWidth = 1.5; g.setLineDash([4, 4]);
  g.beginPath(); g.arc(c.width / 2, c.height / 2, c.width * 0.22, 0, 2 * Math.PI); g.stroke(); g.setLineDash([]);
  const r = rankOf("cell", C.id);
  const t = explanationOf("cell", C.id);
  $("#cell-explanation").textContent = (t === null ? `Candidate #${r.rank} of ${r.of}, mitosis score ${C.score.toFixed(2)}.` : t) +
    (t && S.data.active_version !== "1" ? " (explanation from default settings)" : "");
  const j = judgmentOf(C.id);
  document.querySelectorAll(".judgment button").forEach((b) => b.classList.toggle("on", b.dataset.j === j));
  $("#evidence-buttons").innerHTML = Object.entries(S.defaults.evidence_requests)
    .map(([k, v]) => `<button class="secondary ${S.evidenceRequest === k ? "on" : ""}" data-req="${k}">${v}</button>`).join("");
  if (!S.evidenceRequest) $("#evidence-card").classList.add("hidden");
}

async function judge(value) {        // process 3: [human evaluate] -> mitosis_judgment
  if (!S.selectedCell) return;
  const cur = judgmentOf(S.selectedCell);
  S.data.judgments = await api(`/api/cases/${S.caseId}/judgments`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ cell_id: S.selectedCell, judgment: cur === value ? null : value }),
  });
  renderLists(); renderView(); renderCell(); renderTally();
  if (S.evidenceRequest === "comparison") requestEvidence("comparison");
}

async function requestEvidence(req) { // process 4: evidence_request -> [tool compose] -> evidence_card
  S.evidenceRequest = req;
  const box = $("#evidence-card"), cell = S.selectedCell;
  box.classList.remove("hidden"); box.innerHTML = '<p class="note">Composing evidence…</p>';
  renderCell();
  try {
    const card = await api(`/api/cases/${S.caseId}/evidence?cell_id=${encodeURIComponent(cell)}&request=${req}`);
    if (cell !== S.selectedCell || req !== S.evidenceRequest) return;
    box.innerHTML = `<h3>${esc(card.title)}</h3>
      ${card.images.length ? `<div class="imgs">${card.images.map((i) => `<figure><img src="${i.src}" alt=""><figcaption>${esc(i.caption)}</figcaption></figure>`).join("")}</div>` : ""}
      ${card.histogram ? histHtml(card.histogram) : ""}
      ${card.facts.length ? `<dl>${card.facts.map((f) => `<dt>${esc(f.label)}</dt><dd>${esc(f.value)}</dd>`).join("")}</dl>` : ""}
      <p>${esc(card.text)}</p>`;
  } catch (e) { box.innerHTML = `<p class="note">Could not compose evidence: ${esc(e.message)}</p>`; }
}

function histHtml(h) {
  const max = Math.max(...h.bins, 1);
  return `<div class="hist">${h.bins.map((b, i) => `<div class="${i === h.marked ? "mark" : ""}" style="height:${(b / max) * 100}%" title="${(i / 10).toFixed(1)}–${((i + 1) / 10).toFixed(1)}: ${b}"></div>`).join("")}</div>
    <div class="hist-axis"><span>0</span><span>mitosis score of all candidates</span><span>1</span></div>`;
}

function renderTally() {
  const js = Object.values(S.data.judgments || {});
  const n = (k) => js.filter((j) => j.judgment === k).length;
  const visited = new Set(Object.keys(S.data.judgments || {}).map((id) => id.split("-")[0]));
  $("#tally").innerHTML = `<b>Your judgments</b>: ${n("mitotic")} mitotic · ${n("not_mitotic")} not mitotic · ${n("unsure")} unsure
    <br>across ${visited.size} field(s).`;
}

// ---------- process 5: [human specify] recommendation_settings ----------
async function applySettings(body) {
  try {
    await api(`/api/cases/${S.caseId}/settings`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch (e) { $("#settings-msg").textContent = "Invalid settings: " + e.message; return; }
  S.data = await api(`/api/cases/${S.caseId}`);
  // keep selections only if they still exist under the new recommendations
  if (S.selectedLocal && !findRec("local", S.selectedLocal)) S.selectedLocal = null;
  if (S.selectedHpf && !findRec("hpf", S.selectedHpf)) S.selectedHpf = null;
  if (S.selectedCell && !findRec("cell", S.selectedCell)) { S.selectedCell = null; S.evidenceRequest = null; }
  if (S.view === "hpf" && !S.selectedHpf) S.view = S.selectedLocal ? "local" : "scan";
  if (S.view === "local" && !S.selectedLocal) S.view = "scan";
  renderAll();
}

// ---------- events ----------
function esc(s) { return String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

function bind() {
  $("#upload").onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    const fd = new FormData(); fd.append("file", f);
    try { const { id } = await api("/api/cases", { method: "POST", body: fd }); openCase(id); }
    catch (err) { alert("Upload failed: " + err.message); }
    e.target.value = "";
  };
  $("#sample-btn").onclick = async () => {
    try { const { id } = await api("/api/cases/sample", { method: "POST" }); openCase(id); }
    catch (err) { alert(err.message); }
  };
  $("#case-select").onchange = (e) => e.target.value && openCase(e.target.value);
  document.querySelectorAll(".tabs button").forEach((b) => b.onclick = () => {
    document.querySelectorAll(".tabs button").forEach((x) => x.classList.toggle("active", x === b));
    document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("hidden", t.id !== "tab-" + b.dataset.tab));
  });
  $("#tab-recs").onclick = (e) => {
    const li = e.target.closest("li[data-id]"); if (!li) return;
    ({ local: selectLocal, hpf: selectHpf, cell: selectCell })[li.dataset.level](li.dataset.id);
  };
  $("#criteria-table").onclick = (e) => {
    const th = e.target.closest("th");
    if (th) { const col = th.dataset.col; S.criteriaSort = { col, dir: S.criteriaSort?.col === col ? -S.criteriaSort.dir : -1 }; renderCriteria(); return; }
    const tr = e.target.closest("tr.clickable"); if (tr) selectHpf(tr.dataset.id);
  };
  $("#overview").onclick = (e) => {
    const r = e.target.getBoundingClientRect(), f = S.scan.width / r.width;
    const x = (e.clientX - r.left) * f, y = (e.clientY - r.top) * f;
    const L = recs().local.find((L) => x >= L.x && x <= L.x + L.w && y >= L.y && y <= L.y + L.h);
    if (L) selectLocal(L.id);
  };
  $("#viewer").onclick = (e) => {
    const { level, rec } = hitTest(e); if (!rec) return;
    ({ local: selectLocal, hpf: selectHpf, cell: selectCell })[level](rec.id);
  };
  $("#breadcrumb").onclick = (e) => {
    const go = e.target.dataset.go; if (!go) return;
    S.view = go; if (go === "scan") { S.selectedLocal = null; S.selectedHpf = null; }
    if (go === "local") S.selectedHpf = null;
    renderAll();
  };
  $("#prev-hpf").onclick = () => stepHpf(-1);
  $("#next-hpf").onclick = () => stepHpf(1);
  document.querySelector(".judgment").onclick = (e) => { const b = e.target.closest("button"); if (b) judge(b.dataset.j); };
  $("#evidence-buttons").onclick = (e) => { const b = e.target.closest("button"); if (b) requestEvidence(b.dataset.req); };
  $("#settings-form").onsubmit = (e) => {
    e.preventDefault();
    applySettings(Object.fromEntries([...new FormData(e.target)].map(([k, v]) => [k, Number(v)])));
  };
  document.addEventListener("keydown", (e) => {
    if (!S.data || e.target.matches("input, select, textarea")) return;
    const k = e.key.toLowerCase();
    if (k === "m") judge("mitotic"); else if (k === "n") judge("not_mitotic"); else if (k === "u") judge("unsure");
    else if (e.key === "]" && S.view === "hpf") stepHpf(1); else if (e.key === "[" && S.view === "hpf") stepHpf(-1);
    else if (e.key === "Escape") {
      if (S.view === "hpf") { S.view = S.selectedLocal ? "local" : "scan"; S.selectedHpf = null; }
      else if (S.view === "local") { S.view = "scan"; S.selectedLocal = null; }
      renderAll();
    }
  });
  window.addEventListener("resize", () => S.data && (renderOverview(), renderView()));
}

(async function init() {
  bind();
  S.defaults = await api("/api/defaults");
  await refreshCaseList();
  const id = location.hash.slice(1);
  if (id) openCase(id).catch(() => {});
})();
