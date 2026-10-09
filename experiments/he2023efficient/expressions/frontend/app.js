// System X — attention debugger. Each section maps to one transformation of the design.
const $ = (s) => document.querySelector(s);
const STEPS = [
  ["specify_settings", "1 specify settings", true],
  ["translate", "2 attention maps", false],
  ["mixture_train", "3 fit mixture", false],
  ["mixture_evaluate", "4 score maps", false],
  ["select", "5 select views", false],
  ["annotate", "6 mark points", true],
  ["extract", "7 extract regions", false],
  ["evaluate_loss", "8 loss", false],
  ["fine_tune_request", "9 fine-tune request", true],
  ["train", "10 fine-tune", false],
];
const SETTINGS_FIELDS = [
  // [key, label, type, options|step]
  ["split", "Split to analyse", "select", ["train", "test"]],
  ["target_class", "Class", "select", ["all", "horizontal", "vertical"]],
  ["sample_size", "Images to analyse", "number", 10],
  ["n_components", "Mixture components", "number", 1],
  ["views_per_component", "Views per component", "number", 1],
  ["selection", "Candidate selection", "select", ["representative", "atypical"]],
  ["region_threshold", "Region threshold (× max attention)", "number", 0.05],
  ["region_dilation", "Region dilation (cells)", "number", 1],
  ["positive_radius", "Positive radius (cells)", "number", 1],
  ["lambda_neg", "λ negative-region penalty", "number", 0.5],
  ["beta_pos", "β positive-point reward", "number", 0.1],
  ["lr", "Learning rate", "number", 0.0005],
];
const compColor = (c) => getComputedStyle(document.documentElement).getPropertyValue(`--c${c % 10}`).trim();

let state = null;
let analysisCache = null; // last attention maps + mixture + scores shown before select drops them
let annotations = {}; // view id -> {positive:[], negative:[]}
let lastRound = null;
let dsRows = [], dsPage = 0;

async function api(path, body) {
  const r = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
  if (!r.ok) {
    let msg = r.statusText;
    try { const j = await r.json(); msg = typeof j.detail === "string" ? j.detail : JSON.stringify(j.detail); } catch {}
    throw new Error(msg);
  }
  return r.json();
}
const get = async (p) => (await fetch(p)).json();
function toast(msg) { const t = $("#toast"); t.textContent = msg; t.classList.remove("hidden"); setTimeout(() => t.classList.add("hidden"), 4500); }

// ---------------------------------------------------------------- stepper
function renderStepper() {
  const cur = STEPS.findIndex((s) => s[0] === state.stage);
  $("#stepper").innerHTML = STEPS.map(([k, label, human], i) =>
    `<li class="${i === cur ? "current" : i < cur ? "done" : ""} ${human ? "human" : ""}">${label}</li>`).join("");
}

// -------------------------------------------------------------- classifier
function metricRow(name, v, warn) {
  return `<div class="metric"><span>${name}</span><div class="bar ${warn ? "warn" : ""}"><div style="width:${(v * 100).toFixed(1)}%"></div></div><span>${(v * 100).toFixed(1)}%</span></div>`;
}
function renderClassifier() {
  const c = state.classifier;
  const active = c.versions.find((v) => v.version === c.active_version);
  const m = active.metrics;
  $("#classifier").innerHTML = `
    <div><b>v${active.version}</b> · ${active.note}</div>
    ${metricRow("train accuracy", m.train_acc)}
    ${metricRow("test accuracy", m.test_acc)}
    ${metricRow("conflict accuracy", m.conflict_acc)}
    ${metricRow("attention on marker", m.marker_attention, true)}
    <div class="legend">Conflict set: test images where the corner marker contradicts the training correlation.</div>
    <div class="versions">
      ${c.versions.map((v) => `
        <div class="version ${v.version === c.active_version ? "active" : ""}">
          <span>v${v.version}</span>
          <span title="${v.note}"><span class="spark">
            <span style="height:${v.metrics.test_acc * 22}px" title="test ${(v.metrics.test_acc*100).toFixed(1)}%"></span>
            <span style="height:${v.metrics.conflict_acc * 22}px" title="conflict ${(v.metrics.conflict_acc*100).toFixed(1)}%"></span>
            <span class="m" style="height:${v.metrics.marker_attention * 22}px" title="marker attention ${(v.metrics.marker_attention*100).toFixed(1)}%"></span>
          </span></span>
          ${v.version === c.active_version ? "<span class='status'>active</span>" : `<button data-revert="${v.version}">use</button>`}
        </div>`).join("")}
      <div class="legend">bars: test acc · conflict acc · <span class="neg">marker attention</span></div>
    </div>`;
  document.querySelectorAll("[data-revert]").forEach((b) => b.onclick = async () => {
    state = await api(`/api/revert/${b.dataset.revert}`, {}); analysisCache = null; lastRound = null; await refreshDataset(); render();
  });
}

// ---------------------------------------------------------------- dataset
async function refreshDataset() { dsRows = await get("/api/dataset"); dsPage = 0; renderDataset(); }
function renderDataset() {
  const split = $("#ds-split").value, wrong = $("#ds-wrong").checked;
  const rows = dsRows.filter((r) => (split === "all" || r.split === split) && (!wrong || r.pred !== r.label));
  const n = (f) => dsRows.filter(f).length;
  $("#dataset-summary").innerHTML = `${dsRows.length} images · train ${n((r) => r.split === "train")} · test ${n((r) => r.split === "test")} · with marker ${n((r) => r.has_marker)}`;
  const per = 14, pages = Math.max(1, Math.ceil(rows.length / per));
  dsPage = Math.min(dsPage, pages - 1);
  const slice = rows.slice(dsPage * per, dsPage * per + per);
  $("#dataset-table").innerHTML = `<table><tr><th>id</th><th>split</th><th>label</th><th>marker</th><th>pred</th><th>conf</th></tr>
    ${slice.map((r) => `<tr><td>${r.id}</td><td>${r.split}</td><td>${r.label}</td><td>${r.has_marker ? "●" : ""}</td>
      <td class="${r.pred !== r.label ? "bad" : ""}">${r.pred}</td><td>${r.confidence.toFixed(2)}</td></tr>`).join("")}</table>`;
  $("#ds-page").textContent = `${dsPage + 1} / ${pages} (${rows.length} rows)`;
}
$("#ds-split").onchange = renderDataset; $("#ds-wrong").onchange = renderDataset;
$("#ds-prev").onclick = () => { dsPage = Math.max(0, dsPage - 1); renderDataset(); };
$("#ds-next").onclick = () => { dsPage++; renderDataset(); };

// ------------------------------------------------- 1 [human specify] settings
function renderSettings() {
  const s = state.settings;
  $("#settings-form").innerHTML = SETTINGS_FIELDS.map(([k, label, type, opt]) => type === "select"
    ? `<label>${label}<select name="${k}">${opt.map((o) => `<option ${o === s[k] ? "selected" : ""}>${o}</option>`).join("")}</select></label>`
    : `<label>${label}<input name="${k}" type="number" step="${opt}" value="${s[k]}" /></label>`).join("");
}
function readSettings() {
  const out = {};
  for (const [k, , type] of SETTINGS_FIELDS) {
    const el = $(`#settings-form [name=${k}]`);
    out[k] = type === "select" ? el.value : Number(el.value);
  }
  return out;
}

// --------------------------------- 2–5 tool_1 translate → model_2 → tool_2 select
$("#run-analysis").onclick = async () => {
  const btn = $("#run-analysis"); btn.disabled = true; lastRound = null; annotations = {};
  const status = (t) => $("#chain-status").textContent = t;
  try {
    status("saving settings…"); state = await api("/api/settings", readSettings()); render();
    status("2/5 computing attention maps (tool_1 translate)…"); state = await api("/api/translate", {}); render();
    status("3/5 fitting mixture (model_2 train)…"); state = await api("/api/mixture/train", {}); render();
    status("4/5 scoring maps (model_2 evaluate)…"); state = await api("/api/mixture/evaluate", {});
    analysisCache = { maps: state.attention_maps, mixture: state.mixture, scores: state.scores }; render();
    status("5/5 selecting candidate views (tool_2 select)…"); state = await api("/api/select", {});
    status(""); render();
    $("#annotate-card").scrollIntoView({ behavior: "smooth" });
  } catch (e) { toast(e.message); status(""); }
  btn.disabled = false;
};

function heatCanvas(grid, size) {
  const c = document.createElement("canvas"); c.width = c.height = size;
  const ctx = c.getContext("2d"), n = grid.length, cell = size / n;
  const max = Math.max(...grid.flat()) || 1;
  grid.forEach((row, y) => row.forEach((v, x) => {
    const t = v / max; ctx.fillStyle = `rgb(${Math.round(20 + 235 * t)},${Math.round(20 + 180 * t * t)},${Math.round(90 * (1 - t) + 40 * t)})`;
    ctx.fillRect(x * cell, y * cell, cell + 0.5, cell + 0.5);
  }));
  return c;
}
function renderAnalysis() {
  const a = state.attention_maps ? { maps: state.attention_maps, mixture: state.mixture, scores: state.scores } : analysisCache;
  $("#analysis-card").classList.toggle("hidden", !a);
  if (!a) return;
  const mix = $("#mixture"); mix.innerHTML = "";
  if (a.mixture) a.mixture.weights.forEach((w, k) => {
    const f = document.createElement("figure");
    const cv = heatCanvas(a.mixture.means[k], 96); cv.style.border = `3px solid ${compColor(k)}`;
    f.append(cv); f.insertAdjacentHTML("beforeend", `component ${k}<br>weight ${(w * 100).toFixed(0)}%`);
    mix.append(f);
  }); else mix.innerHTML = "<span class='status'>not fitted yet</span>";
  let items = a.maps.map((m, i) => ({ ...m, score: a.scores ? a.scores[i] : null }));
  if (a.scores) items.sort((p, q) => p.score.component - q.score.component || q.score.log_likelihood - p.score.log_likelihood);
  $("#maps").innerHTML = items.map((m) => `<img src="${m.blend}" title="#${m.id} label ${m.label}, pred ${m.pred} (${m.confidence.toFixed(2)})${m.score ? `\ncomponent ${m.score.component}, log-lik ${m.score.log_likelihood.toFixed(1)}` : ""}"
      style="${m.score ? `border-color:${compColor(m.score.component)}` : ""}">`).join("");
  $("#analysis-details").open = !!state.attention_maps;
}

// ------------------------------- 6 [human select] positive / negative points
function drawView(canvas, view, imgs) {
  const ctx = canvas.getContext("2d"), S = canvas.width, k = S / 32;
  ctx.clearRect(0, 0, S, S);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(imgs.image, 0, 0, S, S);
  ctx.globalAlpha = Number($("#overlay-alpha").value);
  ctx.drawImage(imgs.overlay, 0, 0, S, S);
  ctx.globalAlpha = 1;
  const a = annotations[view.id] || { positive: [], negative: [] };
  for (const p of a.positive) { ctx.fillStyle = "#13a34a"; ctx.strokeStyle = "#fff"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(p.x * k, p.y * k, 6, 0, 7); ctx.fill(); ctx.stroke(); }
  for (const p of a.negative) {
    ctx.strokeStyle = "#fff"; ctx.lineWidth = 5; cross(ctx, p.x * k, p.y * k);
    ctx.strokeStyle = "#dc2626"; ctx.lineWidth = 3; cross(ctx, p.x * k, p.y * k);
  }
}
function cross(ctx, x, y) { ctx.beginPath(); ctx.moveTo(x - 6, y - 6); ctx.lineTo(x + 6, y + 6); ctx.moveTo(x + 6, y - 6); ctx.lineTo(x - 6, y + 6); ctx.stroke(); }
const loadImg = (src) => new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.src = src; });

let viewRedraws = [];
async function renderViews() {
  const show = !!state.candidate_views;
  $("#annotate-card").classList.toggle("hidden", !show);
  if (!show) { viewRedraws = []; $("#views").dataset.key = ""; $("#views").innerHTML = ""; return; }
  const container = $("#views");
  if (container.dataset.key === state.candidate_views.map((v) => v.id).join(",")) { viewRedraws.forEach((f) => f()); return; }
  container.dataset.key = state.candidate_views.map((v) => v.id).join(",");
  container.innerHTML = ""; viewRedraws = [];
  const groups = {};
  state.candidate_views.forEach((v) => (groups[v.component] ??= []).push(v));
  const editable = state.stage === "annotate" || state.stage === "extract" || state.stage === "evaluate_loss" || state.stage === "fine_tune_request";
  for (const [comp, views] of Object.entries(groups)) {
    const g = document.createElement("div"); g.className = "component-group"; g.style.borderColor = compColor(+comp);
    g.innerHTML = `<b>component ${comp}</b> <span class="status">${views.length} view(s)</span><div class="views"></div>`;
    container.append(g);
    for (const v of views) {
      const imgs = { image: await loadImg(v.image), overlay: await loadImg(v.overlay) };
      const fig = document.createElement("figure"); fig.className = "view";
      const cv = document.createElement("canvas"); cv.width = cv.height = 160;
      const meta = document.createElement("div"); meta.className = "meta";
      meta.innerHTML = `<span>#${v.id} · ${v.label}</span>`;
      const clr = document.createElement("button"); clr.textContent = "clear";
      clr.onclick = () => { delete annotations[v.id]; drawView(cv, v, imgs); };
      meta.append(clr);
      fig.append(cv, meta); g.querySelector(".views").append(fig);
      const redraw = () => drawView(cv, v, imgs); viewRedraws.push(redraw); redraw();
      const add = (e, kind) => {
        e.preventDefault();
        if (!editable) return;
        const r = cv.getBoundingClientRect();
        const p = { x: ((e.clientX - r.left) / r.width) * 32, y: ((e.clientY - r.top) / r.height) * 32 };
        const a = (annotations[v.id] ??= { positive: [], negative: [] });
        a[kind].push(p); redraw();
      };
      cv.addEventListener("click", (e) => add(e, e.shiftKey ? "negative" : $("#click-mode").value));
      cv.addEventListener("contextmenu", (e) => add(e, "negative"));
    }
  }
}
$("#overlay-alpha").oninput = () => viewRedraws.forEach((f) => f());

// ------------------------------- 7–8 tool_2 extract → tool_2 evaluate (loss)
$("#done-annotating").onclick = async () => {
  const btn = $("#done-annotating"); btn.disabled = true;
  const status = (t) => $("#annotate-status").textContent = t;
  try {
    const body = Object.fromEntries(Object.entries(annotations).filter(([, a]) => a.positive.length || a.negative.length));
    if (!Object.keys(body).length) throw new Error("Mark at least one point on a view first.");
    status("saving points…"); state = await api("/api/annotations", body);
    status("extracting negative regions (tool_2 extract)…"); state = await api("/api/extract", {});
    status("computing attention loss (tool_2 evaluate)…"); state = await api("/api/loss", {});
    status(""); render();
    $("#loss-card").scrollIntoView({ behavior: "smooth" });
  } catch (e) { toast(e.message); status(""); }
  btn.disabled = false;
};

async function renderLoss() {
  const show = !!(state.negative_regions && state.loss);
  $("#loss-card").classList.toggle("hidden", !show);
  $("#finetune-card").classList.toggle("hidden", !show);
  if (!show) return;
  const L = state.loss;
  $("#loss").innerHTML = `<div class="lossbox">
      <div><b>${L.total.toFixed(3)}</b>attention loss</div>
      <div><b class="neg">${(L.negative_mass * 100).toFixed(1)}%</b>attention inside negative regions</div>
      <div><b class="pos">${(L.positive_mass * 100).toFixed(1)}%</b>attention near positive points</div>
      <div><b>${L.n_views}</b>annotated views</div></div>`;
  const box = $("#regions"); box.innerHTML = "";
  const byId = Object.fromEntries(state.candidate_views.map((v) => [v.id, v]));
  const per = Object.fromEntries(L.per_view.map((p) => [p.id, p]));
  for (const r of state.negative_regions) {
    const v = byId[r.id]; const img = await loadImg(v.image);
    const cv = document.createElement("canvas"); cv.width = cv.height = 112;
    const ctx = cv.getContext("2d"); ctx.imageSmoothingEnabled = false; ctx.drawImage(img, 0, 0, 112, 112);
    const c = 112 / 8;
    r.negative_region.forEach((row, y) => row.forEach((on, x) => { if (on) { ctx.fillStyle = "rgba(220,38,38,.55)"; ctx.fillRect(x * c, y * c, c, c); } }));
    ctx.strokeStyle = "#13a34a"; ctx.lineWidth = 2;
    r.positive_mask.forEach((row, y) => row.forEach((on, x) => { if (on) ctx.strokeRect(x * c + 1, y * c + 1, c - 2, c - 2); }));
    const f = document.createElement("figure"); f.append(cv);
    f.insertAdjacentHTML("beforeend", `#${r.id} · neg ${(per[r.id].negative_mass * 100).toFixed(0)}% · pos ${(per[r.id].positive_mass * 100).toFixed(0)}%`);
    box.append(f);
  }
}

// ------------------------- 9 [human specify] fine_tune_request → 10 model_1 train
document.querySelectorAll("[data-request]").forEach((b) => b.onclick = async () => {
  const all = document.querySelectorAll("#finetune-card button"); all.forEach((x) => x.disabled = true);
  const status = (t) => $("#train-status").textContent = t;
  const before = state.classifier.versions.find((v) => v.version === state.classifier.active_version);
  try {
    status("recording request…"); state = await api("/api/fine_tune_request", { request: b.dataset.request });
    status(`fine-tuning (${b.dataset.request})… this takes a few seconds`); state = await api("/api/train", {});
    const after = state.classifier.versions.at(-1);
    lastRound = { before, after }; analysisCache = null; annotations = {};
    status(""); await refreshDataset(); render();
    $("#round-card").scrollIntoView({ behavior: "smooth" });
  } catch (e) { toast(e.message); status(""); }
  all.forEach((x) => x.disabled = false);
});
$("#discard").onclick = async () => { state = await api("/api/discard", {}); analysisCache = null; annotations = {}; render(); };

function renderRound() {
  $("#round-card").classList.toggle("hidden", !lastRound);
  if (!lastRound) return;
  const { before, after } = lastRound;
  const row = (k, name, lowerBetter) => {
    const d = after.metrics[k] - before.metrics[k]; const good = lowerBetter ? d < 0 : d > 0;
    return `<tr><td>${name}</td><td>${(before.metrics[k] * 100).toFixed(1)}%</td><td>${(after.metrics[k] * 100).toFixed(1)}%</td>
      <td class="${Math.abs(d) < 1e-3 ? "" : good ? "up" : "down"}">${d >= 0 ? "+" : ""}${(d * 100).toFixed(1)}</td></tr>`;
  };
  $("#round").innerHTML = `<p>Classifier <b>v${after.version}</b> created (${after.note}). The process is back at step 1 — adjust settings and <b>Analyze attention</b> again to start another round, or switch versions on the left.</p>
    <table class="compare"><tr><th></th><th>v${before.version}</th><th>v${after.version}</th><th>Δ pts</th></tr>
    ${row("train_acc", "train accuracy")}${row("test_acc", "test accuracy")}${row("conflict_acc", "conflict accuracy")}${row("marker_attention", "attention on marker", true)}</table>`;
}

// ------------------------------------------------------------------ render
function render() {
  renderStepper(); renderClassifier();
  if (!document.activeElement || !$("#settings-form").contains(document.activeElement)) renderSettings();
  renderAnalysis(); renderViews(); renderLoss(); renderRound();
}

(async () => {
  $("#chain-status").textContent = "loading dataset and baseline classifier…";
  state = await get("/api/state");
  $("#chain-status").textContent = "";
  await refreshDataset();
  render();
})();
