import { esc, renderFrequencyBars, renderCooccurrenceView, polygonSvg } from "./views.js";

// ---------- client state (named after the design's identifiers) ----------
const ui = {
  st: null,                 // server state
  model_choice: "simple_cnn",
  focus_label: null,
  ranking_criterion: "false_negative",
  ranked_cases: [],
  predictions: {},          // image -> {probabilities, ground_truth}
  selected_images: new Set(),
  activeImage: null,
  showHeatmap: true,
  draft: [],                // polygon being drawn
  selectedRound: null,
  lastJobStatus: null,
};

const $ = (s) => document.querySelector(s);
const fmt = (v, d = 3) => (v === null || v === undefined ? "–" : Number(v).toFixed(d));

async function api(path, opts = {}) {
  const res = await fetch(path, {
    headers: opts.body && !(opts.body instanceof FormData) ? { "Content-Type": "application/json" } : {},
    ...opts,
    body: opts.body && !(opts.body instanceof FormData) ? JSON.stringify(opts.body) : opts.body,
  });
  if (!res.ok) {
    let msg = res.statusText;
    try { const j = await res.json(); msg = typeof j.detail === "string" ? j.detail : JSON.stringify(j.detail); } catch {}
    alert(msg);
    throw new Error(msg);
  }
  return res.json();
}

// ---------- tabs ----------
function showTab(name) {
  document.querySelectorAll("nav button").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
  document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.id === `tab-${name}`));
  if (name === "inspect") refreshInspect();
  if (name === "review") renderReview();
}
document.querySelectorAll("nav button").forEach((b) => (b.onclick = () => showTab(b.dataset.tab)));

// ---------- job polling (loading states for tool train / model assign) ----------
function renderJob(job) {
  const el = $("#jobbar");
  el.classList.toggle("error", job.status === "error");
  if (job.status === "idle") { el.innerHTML = ""; return; }
  const last = [...(job.log || [])].reverse();
  const ep = last.find((e) => e.epoch);
  const msg = last.find((e) => e.message);
  const pct = ep ? (100 * ep.epoch) / ep.epochs : job.status === "done" ? 100 : 5;
  const label = { train: "Training classifier", finetune: "Fine-tuning", decision: "Updating predictions & heatmaps" }[job.kind] || job.kind;
  if (job.status === "running") {
    el.innerHTML = `${label}… ${ep ? `epoch ${ep.epoch}/${ep.epochs} · loss ${fmt(ep.loss)}${ep.attention_loss !== undefined ? ` · attention ${fmt(ep.attention_loss)}` : ""}` : esc(msg?.message || "")}
      <div class="bar"><div style="width:${pct}%"></div></div>`;
  } else if (job.status === "error") el.textContent = `${label} failed: ${job.error}`;
  else el.textContent = `${label} finished`;
}

async function poll() {
  const job = await api("/api/job");
  renderJob(job);
  const prev = ui.lastJobStatus;
  ui.lastJobStatus = job.status;
  if (job.status === "running") { setBusy(true); setTimeout(poll, 700); return; }
  setBusy(false);
  if (prev === "running") {
    await loadState();
    if (job.status === "done") {
      if (job.kind === "train") { ui.selected_images.clear(); showTab("inspect"); }
      if (job.kind === "finetune") { ui.selectedRound = ui.st.rounds.length; showTab("review"); }
      if (job.kind === "decision") { ui.selected_images.clear(); ui.activeImage = null; showTab(ui.st.finished ? "review" : "inspect"); }
    }
  }
}
function setBusy(b) {
  ["#train-btn", "#finetune-btn", "#load-sample"].forEach((s) => { const e = $(s); if (e) e.disabled = b || (s === "#finetune-btn" && !canFinetune()); });
}
const canFinetune = () => ui.st && ui.st.current_version && ui.st.annotations.length > 0 && !ui.st.finished;

async function loadState() {
  ui.st = await api("/api/state");
  renderSetup();
}

// ---------- process 1: data and model setup ----------
function renderSetup() {
  const st = ui.st;
  if (st.dataset) {
    $("#dataset-summary").innerHTML = `<p><b>${st.dataset.n_images}</b> images · <b>${st.dataset.labels.length}</b> labels: ${st.dataset.labels.map(esc).join(", ")}</p>`;
    const s = st.label_statistics;
    const lpi = Object.entries(s.labels_per_image).map(([k, v]) => `${k} label${k === "1" ? "" : "s"}: ${v}`).join(" · ");
    $("#label-stats").className = "";
    $("#label-stats").innerHTML = `<div class="stats"><div><h3>Frequency</h3>${renderFrequencyBars(s)}<p class="hint">${lpi}</p></div>
      <div><h3>Co-occurrence</h3>${renderCooccurrenceView(s)}</div></div>`;
  }
  // [human_1 select] model_choice_1
  if (st.model_choice) ui.model_choice = st.model_choice;
  $("#model-choice").innerHTML = `<div class="choices">${Object.entries(st.model_choices)
    .map(([k, d]) => `<label class="choice ${k === ui.model_choice ? "on" : ""}"><input type="radio" name="model" value="${k}" ${k === ui.model_choice ? "checked" : ""}/> <div><b>${k}</b><div class="hint">${esc(d)}</div></div></label>`)
    .join("")}</div>`;
  document.querySelectorAll("input[name=model]").forEach((r) => (r.onchange = () => { ui.model_choice = r.value; renderSetup(); }));
  // [human_1 specify] training_config_1
  const form = $("#config-form");
  if (!form.dataset.ready) {
    const c = st.training_config || st.default_training_config;
    const fields = [
      ["epochs", "Epochs", "number", 1], ["learning_rate", "Learning rate", "number", "any"], ["batch_size", "Batch size", "number", 1],
      ["image_size", "Image size (px)", "select", [64, 96, 128, 160, 224]], ["val_fraction", "Validation fraction", "number", 0.01],
      ["test_fraction", "Test fraction", "number", 0.01], ["seed", "Random seed", "number", 1],
      ["finetune_epochs", "Fine-tune epochs", "number", 1], ["attention_loss_weight", "Attention loss weight", "number", "any"],
    ];
    form.innerHTML = fields.map(([k, l, t, step]) => t === "select"
      ? `<label>${l}<select name="${k}">${step.map((v) => `<option ${v == c[k] ? "selected" : ""}>${v}</option>`).join("")}</select></label>`
      : `<label>${l}<input name="${k}" type="number" step="${step}" value="${c[k]}"/></label>`).join("");
    form.dataset.ready = "1";
  }
  $("#train-btn").disabled = !st.dataset || st.job.status === "running";
  $("#split-summary").innerHTML = st.split
    ? `Current split: ${st.split.training_images} training · ${st.split.validation_images} validation · ${st.split.test_images} test. Classifier versions: ${st.versions.length}.`
    : "";
}

$("#load-sample").onclick = async () => { $("#load-sample").disabled = true; try { await api("/api/dataset/sample", { method: "POST" }); await loadState(); } finally { $("#load-sample").disabled = false; } };
$("#upload-form").onsubmit = async (e) => {
  e.preventDefault();
  const fd = new FormData();
  for (const f of e.target.images.files) fd.append("images", f);
  fd.append("labels", e.target.labels.files[0]);
  await api("/api/dataset/upload", { method: "POST", body: fd });
  await loadState();
};
$("#train-btn").onclick = async () => {
  if (ui.st.versions.length && !confirm("Retraining discards all classifier versions and rounds. Continue?")) return;
  const cfg = {};
  for (const el of $("#config-form").elements) cfg[el.name] = Number(el.value);
  await api("/api/train", { method: "POST", body: { model_choice: ui.model_choice, training_config: cfg } });
  poll();
};

// ---------- process 2 / 3: inspect, rank, select, annotate, approve ----------
async function refreshInspect() {
  const st = ui.st;
  if (!st?.has_predictions) return;
  const labels = st.dataset.labels;
  if (!ui.focus_label || !labels.includes(ui.focus_label)) ui.focus_label = labels[0];
  $("#focus-label").innerHTML = labels.map((l) => `<option ${l === ui.focus_label ? "selected" : ""}>${esc(l)}</option>`).join("");
  $("#ranking-criterion").innerHTML = Object.entries(st.ranking_criteria).map(([k, d]) => `<option value="${k}" ${k === ui.ranking_criterion ? "selected" : ""} title="${esc(d)}">${esc(d)}</option>`).join("");
  $("#current-version").textContent = `classifier_${st.current_version}${st.finished ? " · final" : ""}`;
  const preds = await api("/api/predictions");
  ui.predictions = Object.fromEntries(preds.rows.map((r) => [r.image, r]));
  await rank();
}
$("#focus-label").onchange = (e) => { ui.focus_label = e.target.value; ui.draft = []; rank(); };
$("#ranking-criterion").onchange = (e) => { ui.ranking_criterion = e.target.value; rank(); };

async function rank() {
  // [tool rank] -> ranked_cases_1
  const r = await api(`/api/rank?label=${encodeURIComponent(ui.focus_label)}&criterion=${ui.ranking_criterion}`);
  ui.ranked_cases = r.rows;
  renderRanked();
  renderWorkspace();
}

const heatUrl = (v, label, im) => `/api/heatmap/${v}/${encodeURIComponent(label)}/${encodeURIComponent(im)}`;
const annotationFor = (im, label = ui.focus_label) => ui.st.annotations.find((a) => a.image === im && a.label === label);

function renderRanked() {
  const v = ui.st.current_version;
  const rows = ui.ranked_cases.map((r) => {
    const a = annotationFor(r.image);
    return `<tr class="${r.image === ui.activeImage ? "active" : ""}" data-im="${esc(r.image)}">
      <td><input type="checkbox" class="sel" ${ui.selected_images.has(r.image) ? "checked" : ""}/></td>
      <td>${r.rank}</td>
      <td><img class="thumb" loading="lazy" src="${heatUrl(v, ui.focus_label, r.image)}" alt=""/></td>
      <td>${esc(r.image)}</td>
      <td><span class="prob"><div style="width:${r.probability * 100}%"></div></span>${fmt(r.probability, 2)}</td>
      <td>${r.ground_truth ? "present" : "absent"}</td>
      <td><span class="outcome ${r.outcome}">${r.outcome}</span></td>
      <td>${a ? `<span class="badge ${a.source}">${a.source === "accepted" ? "approved" : "polygon"}</span>` : ""}</td></tr>`;
  }).join("");
  $("#ranked-table").className = "";
  $("#ranked-table").innerHTML = `<table><thead><tr><th></th><th>#</th><th>Grad-CAM</th><th>Image</th><th>P(${esc(ui.focus_label)})</th><th>Truth</th><th></th><th>Guidance</th></tr></thead><tbody>${rows}</tbody></table>`;
  $("#ranked-table").querySelectorAll("tr[data-im]").forEach((tr) => {
    const im = tr.dataset.im;
    // [human_1 select] -> selected_images_1
    tr.querySelector(".sel").onchange = (e) => {
      if (e.target.checked) { ui.selected_images.add(im); ui.activeImage = im; } else { ui.selected_images.delete(im); if (ui.activeImage === im) ui.activeImage = [...ui.selected_images][0] || null; }
      ui.draft = []; renderRanked(); renderWorkspace();
    };
    tr.querySelector("img").onclick = () => { ui.selected_images.add(im); ui.activeImage = im; ui.draft = []; renderRanked(); renderWorkspace(); };
  });
  const n = ui.st.annotations.length;
  const drawn = ui.st.annotations.filter((a) => a.source === "drawn").length;
  $("#guidance-count").textContent = n ? `${n} guidance region${n > 1 ? "s" : ""} (${drawn} drawn, ${n - drawn} approved)` : "No guidance yet";
  setBusy(ui.lastJobStatus === "running");
}

function renderWorkspace() {
  const strip = $("#selected-strip");
  const v = ui.st.current_version;
  strip.innerHTML = [...ui.selected_images].map((im) => {
    const a = annotationFor(im);
    return `<div class="tile ${im === ui.activeImage ? "on" : ""}" data-im="${esc(im)}" title="${esc(im)}"><img src="/api/image/${encodeURIComponent(im)}"/>${a ? `<span class="dot ${a.source}"></span>` : ""}</div>`;
  }).join("");
  strip.querySelectorAll(".tile").forEach((t) => (t.onclick = () => { ui.activeImage = t.dataset.im; ui.draft = []; renderRanked(); renderWorkspace(); }));
  const im = ui.activeImage;
  const box = $("#annotator");
  if (!im) { box.className = "empty"; box.textContent = "Select images in the list to annotate them."; return; }
  box.className = "";
  const p = ui.predictions[im];
  const labels = ui.st.dataset.labels;
  const a = annotationFor(im);
  box.innerHTML = `<div class="annot">
    <div><div class="canvas-wrap"><canvas id="cv" width="420" height="420"></canvas></div>
      <p class="hint">Click to add polygon points where the classifier <i>should</i> look for <b>${esc(ui.focus_label)}</b>; double-click or “Save polygon” to finish.</p></div>
    <div class="side">
      <div><b>${esc(im)}</b></div>
      <label><input type="checkbox" id="toggle-heat" ${ui.showHeatmap ? "checked" : ""}/> Show Grad-CAM for “${esc(ui.focus_label)}” (classifier_${v})</label>
      <table class="labelprobs"><tr><th>Label</th><th>P</th><th>Truth</th></tr>${labels.map((l, j) => `<tr><td>${l === ui.focus_label ? `<b>${esc(l)}</b>` : esc(l)}</td><td><span class="prob"><div style="width:${p.probabilities[j] * 100}%"></div></span>${fmt(p.probabilities[j], 2)}</td><td>${p.ground_truth[j] ? "✓" : ""}</td></tr>`).join("")}</table>
      <div>Guidance: ${a ? `<span class="badge ${a.source}">${a.source === "accepted" ? "approved model attention" : "drawn polygon"}</span>` : "<span class='hint'>none</span>"}</div>
      <div>
        <button id="save-poly" class="primary">Save polygon</button>
        <button id="undo-pt">Undo point</button>
        <button id="clear-draft">Clear drawing</button>
      </div>
      <div>
        <button id="approve" class="good" title="The model already looks at a clinically reasonable region: use its attention as guidance">Approve model attention</button>
        <button id="remove-guide" class="bad" ${a ? "" : "disabled"}>Remove guidance</button>
      </div>
    </div></div>`;
  const cv = $("#cv"), ctx = cv.getContext("2d");
  const bg = new Image();
  bg.src = ui.showHeatmap ? heatUrl(v, ui.focus_label, im) : `/api/image/${encodeURIComponent(im)}`;
  const draw = () => {
    ctx.clearRect(0, 0, cv.width, cv.height);
    if (bg.complete) ctx.drawImage(bg, 0, 0, cv.width, cv.height);
    const poly = (pts, stroke, fill, closed) => {
      if (!pts.length) return;
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x * cv.width, y * cv.height) : ctx.moveTo(x * cv.width, y * cv.height)));
      if (closed) ctx.closePath();
      ctx.lineWidth = 2; ctx.strokeStyle = stroke; ctx.stroke();
      if (fill) { ctx.fillStyle = fill; ctx.fill(); }
      pts.forEach(([x, y]) => { ctx.fillStyle = stroke; ctx.fillRect(x * cv.width - 3, y * cv.height - 3, 6, 6); });
    };
    if (a && !ui.draft.length) poly(a.polygon, a.source === "accepted" ? "#60a5fa" : "#22c55e", "rgba(34,197,94,0.12)", true);
    poly(ui.draft, "#facc15", null, false);
  };
  bg.onload = draw;
  draw();
  // [human_1 specify] -> annotation_masks_1
  cv.onclick = (e) => {
    const r = cv.getBoundingClientRect();
    ui.draft.push([(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]);
    draw();
  };
  const save = async () => {
    if (ui.draft.length < 3) { alert("A polygon needs at least 3 points."); return; }
    const res = await api("/api/annotations", { method: "POST", body: { image: im, label: ui.focus_label, polygon: ui.draft } });
    ui.st.annotations = res.annotations; ui.draft = []; renderRanked(); renderWorkspace();
  };
  cv.ondblclick = (e) => { e.preventDefault(); ui.draft.pop(); save(); };
  $("#save-poly").onclick = save;
  $("#undo-pt").onclick = () => { ui.draft.pop(); draw(); };
  $("#clear-draft").onclick = () => { ui.draft = []; draw(); };
  $("#toggle-heat").onchange = (e) => { ui.showHeatmap = e.target.checked; renderWorkspace(); };
  // Process 3: [human_1 select] approved_heatmaps_1 -> [tool translate] accepted_masks_1
  $("#approve").onclick = async () => {
    const res = await api("/api/approve", { method: "POST", body: { image: im, label: ui.focus_label } });
    ui.st.annotations = res.annotations; ui.draft = []; renderRanked(); renderWorkspace();
  };
  $("#remove-guide").onclick = async () => {
    const res = await api(`/api/annotations?image=${encodeURIComponent(im)}&label=${encodeURIComponent(ui.focus_label)}`, { method: "DELETE" });
    ui.st.annotations = res.annotations; renderRanked(); renderWorkspace();
  };
}

// [tool train] with guidance (processes 2 and 3)
$("#finetune-btn").onclick = async () => { await api("/api/finetune", { method: "POST" }); poll(); };

// ---------- process 2 tail: evaluation, comparisons, reviews, loop ----------
function renderReview() {
  const st = ui.st;
  if (!st || !st.rounds.length) return;
  if (!ui.selectedRound) ui.selectedRound = st.rounds.length;
  $("#rounds-list").className = "";
  $("#rounds-list").innerHTML = `${st.finished ? `<div class="banner">The physician marked classifier_${st.current_version} as satisfactory.</div>` : ""}
    <table><thead><tr><th>Round</th><th>Base → candidate</th><th>Guidance</th><th>Macro AUC before → after</th><th>Macro F1 before → after</th><th>Engineer review</th><th>Physician decision</th></tr></thead><tbody>
    ${st.rounds.map((r) => {
      const m = r.performance_metrics.at(-1);
      return `<tr class="round-row ${r.round === ui.selectedRound ? "on" : ""}" data-r="${r.round}"><td>${r.round}</td><td>classifier_${r.base_version} → classifier_${r.candidate_version}</td><td>${r.guidance.length}</td>
      <td>${fmt(m.before.auc)} → ${fmt(m.after.auc)} ${delta(m.before.auc, m.after.auc)}</td><td>${fmt(m.before.f1)} → ${fmt(m.after.f1)} ${delta(m.before.f1, m.after.f1)}</td>
      <td>${r.technical_review ? "✓" : "<span class='hint'>pending</span>"}</td><td>${r.decision ? `<span class="decision ${r.decision}">${r.decision}</span>` : "<span class='hint'>pending</span>"}</td></tr>`;
    }).join("")}</tbody></table>`;
  $("#rounds-list").querySelectorAll(".round-row").forEach((tr) => (tr.onclick = () => { ui.selectedRound = Number(tr.dataset.r); renderReview(); }));
  renderRoundDetail(st.rounds[ui.selectedRound - 1]);
}

function delta(a, b) {
  if (a == null || b == null) return "";
  const d = b - a;
  if (Math.abs(d) < 0.0005) return `<span class="delta">±0</span>`;
  return `<span class="delta ${d > 0 ? "up" : "down"}">(${d > 0 ? "+" : ""}${d.toFixed(3)})</span>`;
}

function renderRoundDetail(r) {
  const st = ui.st;
  const latest = r.round === st.rounds.length;
  const keys = ["auc", "f1", "precision", "recall", "accuracy"];
  const metricsTable = `<table class="metrics"><thead><tr><th>Label</th><th class="num">n+</th>${keys.map((k) => `<th class="num">${k.toUpperCase()} before</th><th class="num">after</th>`).join("")}</tr></thead><tbody>
    ${r.performance_metrics.map((m) => `<tr><td>${m.label === "macro average" ? "<b>macro average</b>" : esc(m.label)}</td><td class="num">${m.support}</td>${keys.map((k) => `<td class="num">${fmt(m.before[k])}</td><td class="num">${fmt(m.after[k])} ${delta(m.before[k], m.after[k])}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  const comps = r.attention_comparisons.map((c) => `<div class="compare">
      <div class="meta"><b>${esc(c.image)}</b> · ${esc(c.label)} · ${esc(c.set)}
        ${c.inside_before !== undefined ? `<br>attention inside guidance: ${(c.inside_before * 100).toFixed(0)}% → <b>${(c.inside_after * 100).toFixed(0)}%</b>` : ""}
        ${c.before_probability !== undefined ? `<br>P(${esc(c.label)}): ${fmt(c.before_probability, 2)} → <b>${fmt(c.after_probability, 2)}</b>` : ""}</div>
      <div class="pair">
        <figure><img loading="lazy" src="${heatUrl(r.base_version, c.label, c.image)}"/>${polygonSvg(c.polygon)}<figcaption>before · classifier_${r.base_version}</figcaption></figure>
        <figure><img loading="lazy" src="${heatUrl(r.candidate_version, c.label, c.image)}"/>${polygonSvg(c.polygon)}<figcaption>after · classifier_${r.candidate_version}</figcaption></figure>
      </div></div>`).join("");
  $("#round-detail").innerHTML = `
    <div class="card"><h2>Round ${r.round} · test-set performance <small>classifier_${r.base_version} vs classifier_${r.candidate_version} on held-out test images</small></h2>${metricsTable}</div>
    <div class="card"><h2>Attention before and after fine-tuning <small>dashed outline = guidance region</small></h2><div class="compare-grid">${comps}</div></div>
    <div class="review-grid">
      <div class="card"><h2>ML engineer review <small>technical comments</small></h2>
        <textarea id="tech-review" placeholder="e.g. AUC for nodule dropped; attention moved off the corner marker; consider more epochs…">${esc(r.technical_review || "")}</textarea>
        <button id="save-review" class="primary">Save review</button> <span id="review-saved" class="hint"></span></div>
      <div class="card"><h2>Physician decision</h2>
        ${r.decision ? `<p>Decision: <span class="decision ${r.decision}">${r.decision}</span>${r.decision_note ? ` — ${esc(r.decision_note)}` : ""}</p>` : latest ? `
        <textarea id="decision-note" placeholder="Optional note"></textarea>
        <p class="hint">Accept keeps classifier_${r.candidate_version} and returns to inspection for another round. Revert discards it and continues from classifier_${r.base_version}.</p>
        <button id="d-accept" class="primary">Accept &amp; refine again</button>
        <button id="d-revert" class="bad">Revert to classifier_${r.base_version}</button>
        <button id="d-done" class="good">Satisfied — finish</button>` : `<p class="hint">Superseded by a later round.</p>`}
      </div>
    </div>`;
  // [human_2 evaluate] -> technical_review_1
  $("#save-review").onclick = async () => {
    await api(`/api/rounds/${r.round}/review`, { method: "POST", body: { technical_review: $("#tech-review").value } });
    r.technical_review = $("#tech-review").value; $("#review-saved").textContent = "saved"; renderReview();
  };
  // [human_1 evaluate] -> loop back to process 2's start
  const decide = (decision) => async () => {
    await api(`/api/rounds/${r.round}/decision`, { method: "POST", body: { decision, note: $("#decision-note").value } });
    poll();
  };
  if ($("#d-accept")) { $("#d-accept").onclick = decide("accept"); $("#d-revert").onclick = decide("revert"); $("#d-done").onclick = decide("satisfied"); }
}

// ---------- boot ----------
await loadState();
poll();
