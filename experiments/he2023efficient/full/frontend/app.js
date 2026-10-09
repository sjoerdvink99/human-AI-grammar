// System X frontend. Names follow the design identifiers (settings, candidate_views, positive_points, ...).
const $ = (s) => document.querySelector(s);
const SCALE = 4; // 64px images are shown at 256px
const STEPS = [
  ["settings", "human specify · settings"],
  ["attention", "tool_1 translate · attention maps"],
  ["mixture", "model_2 train · mixture"],
  ["scores", "model_2 evaluate · scores"],
  ["candidates", "tool_2 select · candidates"],
  ["annotate", "human select · clicks"],
  ["regions", "tool_2 extract · regions"],
  ["loss", "tool_2 evaluate · loss"],
  ["confirm", "human specify · fine-tune?"],
  ["train", "model_1 train · classifier"],
];

const ui = {
  server: null,
  annotations: {}, // id -> {pos: [[x,y]], neg: [[x,y]]}   (positive_points / negative_points)
  guidance: null, // response of /api/guidance                (negative_regions + loss)
  mode: "pos",
  opacity: 0.6,
  imgs: {},
  ds: { split: "pool", offset: 0, limit: 25 },
};

async function api(path, body, busyMsg) {
  if (busyMsg) busy(busyMsg);
  try {
    const r = await fetch(path, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await r.json();
    if (!r.ok) throw new Error(typeof data.detail === "string" ? data.detail : JSON.stringify(data.detail));
    return data;
  } catch (e) {
    toast(e.message);
    throw e;
  } finally {
    if (busyMsg) busy(null);
  }
}

function busy(msg) {
  $("#busy").classList.toggle("hidden", !msg);
  $("#busy-msg").textContent = msg || "";
}
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.remove("hidden");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.add("hidden"), 5000);
}

// ---------- step bar ----------
function renderSteps(active) {
  const order = STEPS.map((s) => s[0]);
  const ai = order.indexOf(active);
  $("#steps").innerHTML = STEPS.map(([k, label], i) => {
    const [actor, op] = label.split(" · ");
    return `<li class="${i < ai ? "done" : i === ai ? "active" : ""}"><b>${actor}</b><span>${op}</span></li>`;
  }).join("");
}
function currentStep() {
  const s = ui.server.step;
  if (s === "settings") return "settings";
  if (s === "annotate") return "annotate";
  if (s === "confirm") return "confirm";
  return s;
}

// ---------- settings_1 (instruction record) ----------
const SETTING_LABELS = {
  batch_size: "Images per round",
  n_components: "Mixture components",
  strategy: "Informativeness",
  learning_rate: "Learning rate",
  epochs: "Fine-tune epochs",
  guidance_weight: "Guidance weight λ",
  replay_size: "Replay images / step",
  pos_radius: "Focus radius (px)",
  neg_radius: "Region max radius (px)",
  color_tolerance: "Region colour tolerance",
  reuse_annotations: "Reuse earlier annotations",
};
function renderSettings() {
  const { settings, settings_schema } = ui.server;
  $("#settings-form").innerHTML = Object.entries(settings_schema)
    .map(([k, sch]) => {
      const v = settings[k];
      const title = sch.description ? ` title="${sch.description}"` : "";
      let input;
      if (sch.enum) input = `<select name="${k}">${sch.enum.map((o) => `<option ${o === v ? "selected" : ""}>${o}</option>`).join("")}</select>`;
      else if (sch.type === "boolean") input = `<input type="checkbox" name="${k}" ${v ? "checked" : ""}/>`;
      else {
        const step = sch.type === "integer" ? 1 : "any";
        const min = sch.minimum ?? sch.exclusiveMinimum ?? "";
        const max = sch.maximum ?? "";
        input = `<input type="number" name="${k}" value="${v}" step="${step}" min="${min}" max="${max}"/>`;
      }
      return `<label${title}><span>${SETTING_LABELS[k] || k}</span>${input}</label>`;
    })
    .join("");
}
function readSettings() {
  const out = {};
  const sch = ui.server.settings_schema;
  for (const el of $("#settings-form").elements) {
    const t = sch[el.name];
    if (!t) continue;
    out[el.name] = t.type === "boolean" ? el.checked : t.enum ? el.value : Number(el.value);
  }
  return out;
}

// ---------- classifier (artifact numeric) ----------
function bar(label, v, cls = "") {
  const pct = Math.max(0, Math.min(1, v)) * 100;
  return `<div class="metric"><span>${label}</span><div class="bar ${cls}"><i style="width:${pct}%"></i></div><b>${(v * 100).toFixed(1)}%</b></div>`;
}
function renderClassifier() {
  const h = ui.server.history;
  const cur = h[h.length - 1].metrics;
  $("#clf-version").textContent = `classifier_${ui.server.version}`;
  let html = "";
  if (cur.val_accuracy !== undefined) html += bar("Validation accuracy", cur.val_accuracy);
  if (cur.test_accuracy !== undefined) html += bar("Counterfactual accuracy", cur.test_accuracy);
  if (cur.attention_on_tag !== undefined) html += bar("Attention on spurious tag", cur.attention_on_tag, "bad");
  if (ui.server.synthetic)
    html += `<p class="muted small">Counterfactual test: tag colours are random, so only the shape predicts the class. Chance is ${(100 / ui.server.classes.length).toFixed(0)}%. The tag covers ~5% of the image.</p>`;
  $("#metrics").innerHTML = html;
  const f = (x) => (x === undefined || x === null ? "–" : (x * 100).toFixed(1));
  $("#history").innerHTML = h
    .map((r) => `<tr><td>${r.version}</td><td>${f(r.metrics.val_accuracy)}</td><td>${f(r.metrics.test_accuracy)}</td><td>${f(r.metrics.attention_on_tag)}</td><td>${r.new_annotations ?? "–"}</td></tr>`)
    .reverse()
    .join("");
}

// ---------- dataset_1 (artifact tabular) ----------
async function loadDataset() {
  const { split, offset, limit } = ui.ds;
  const d = await api(`/api/dataset?split=${split}&offset=${offset}&limit=${limit}`);
  $("#ds-count").textContent = `${offset + 1}–${Math.min(offset + limit, d.total)} of ${d.total}`;
  const cols = d.rows.length ? Object.keys(d.rows[0]).filter((c) => c !== "split") : [];
  $("#ds-head").innerHTML = `<tr><th></th>${cols.map((c) => `<th>${c.replace(/_/g, " ")}</th>`).join("")}</tr>`;
  $("#ds-body").innerHTML = d.rows
    .map((r) => {
      const wrong = r.prediction && r.prediction !== r.label ? "wrong" : "";
      return `<tr class="${wrong}"><td><img src="/api/image/${r.id}.png" width="32" height="32"/></td>${cols
        .map((c) => `<td>${r[c] === null || r[c] === undefined ? "" : typeof r[c] === "boolean" ? (r[c] ? "✓" : "✗") : r[c]}</td>`)
        .join("")}</tr>`;
    })
    .join("");
}

// ---------- mixture_1 + scores_1 ----------
function renderRound() {
  const r = ui.server.round;
  $("#round-card").classList.toggle("hidden", !r);
  if (!r) return;
  $("#round-version").textContent = `from classifier_${r.classifier_version}`;
  $("#mixture").innerHTML = r.mixture
    .map(
      (m) => `<figure><img src="${m.mean_map}" width="72" height="72"/><figcaption>mode ${m.component}<br><div class="bar thin"><i style="width:${m.weight * 100}%"></i></div>${(m.weight * 100).toFixed(0)}% · ${m.count} imgs</figcaption></figure>`
    )
    .join("");
  // Strip plot of scores, one row for each component.
  const svg = $("#scores");
  const W = svg.clientWidth || 520, K = r.mixture.length, rowH = 18, H = K * rowH + 24;
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("height", H);
  // Signed log scale: z-scored informativeness has long tails.
  const t = (v) => Math.sign(v) * Math.log1p(Math.abs(v));
  const xs = r.scores.map((s) => t(s.score));
  const lo = Math.min(...xs), hi = Math.max(...xs);
  const X = (v) => 40 + ((t(v) - lo) / (hi - lo || 1)) * (W - 50);
  let g = "";
  for (let k = 0; k < K; k++) g += `<text x="0" y="${k * rowH + 13}" class="axis">mode ${k}</text>`;
  const sorted = [...r.scores].sort((a, b) => a.selected - b.selected);
  for (const s of sorted) {
    const y = s.component * rowH + 9 + (s.selected ? 0 : (Math.random() - 0.5) * 8);
    g += s.selected ? `<circle cx="${X(s.score)}" cy="${y}" r="4.5" class="sel"/>` : `<circle cx="${X(s.score)}" cy="${y}" r="2" class="pt"/>`;
  }
  g += `<text x="40" y="${H - 4}" class="axis">less informative</text><text x="${W - 4}" y="${H - 4}" class="axis" text-anchor="end">more informative →</text>`;
  svg.innerHTML = g;
}

// ---------- candidate_views_1 + positive/negative points ----------
function loadImg(src) {
  if (!ui.imgs[src]) {
    const im = new Image();
    im.src = src;
    ui.imgs[src] = new Promise((res) => (im.onload = () => res(im)));
  }
  return ui.imgs[src];
}
function renderCandidates() {
  const r = ui.server.round;
  const show = r && (ui.server.step === "annotate" || ui.server.step === "confirm");
  $("#annotate-card").classList.toggle("hidden", !show);
  if (!show) return;
  const wrap = $("#candidates");
  wrap.innerHTML = "";
  if (!r.candidates.length) wrap.innerHTML = `<p class="muted">Every pool image is already annotated.</p>`;
  for (const c of r.candidates) {
    ui.annotations[c.id] ||= { pos: [], neg: [] };
    const card = document.createElement("div");
    card.className = "cand";
    const ok = c.prediction === c.label;
    const g = ui.guidance?.images.find((x) => x.id === c.id);
    card.innerHTML = `
      <canvas width="${64 * SCALE}" height="${64 * SCALE}"></canvas>
      <div class="meta">
        <div><b>#${c.id}</b> label <b>${c.label}</b> · pred <b class="${ok ? "ok" : "bad"}">${c.prediction}</b> ${(c.confidence * 100).toFixed(0)}%</div>
        <div class="muted">score ${c.score.toFixed(2)} · mode ${c.component} · ambiguity ${c.ambiguity.toFixed(2)}</div>
        ${g ? `<div class="loss-line">loss <b>${g.loss.toFixed(3)}</b>${g.attention_in_negative !== null ? ` · attn in “not here” ${(g.attention_in_negative * 100).toFixed(1)}%` : ""}${g.attention_in_positive !== null ? ` · attn in “focus” ${(g.attention_in_positive * 100).toFixed(1)}%` : ""}</div>` : ""}
        <button class="ghost small clear">clear clicks</button>
      </div>`;
    const cv = card.querySelector("canvas");
    cv.addEventListener("click", (e) => onCanvasClick(e, c.id, e.shiftKey ? "neg" : ui.mode, cv));
    cv.addEventListener("contextmenu", (e) => { e.preventDefault(); onCanvasClick(e, c.id, "neg", cv); });
    card.querySelector(".clear").onclick = () => { ui.annotations[c.id] = { pos: [], neg: [] }; drawCandidate(cv, c); updateCount(); };
    card.classList.toggle("locked", ui.server.step === "confirm");
    wrap.appendChild(card);
    drawCandidate(cv, c);
  }
  updateCount();
}
function onCanvasClick(e, id, mode, cv) {
  if (ui.server.step !== "annotate") return toast("Go back to annotation to change the clicks.");
  const rect = cv.getBoundingClientRect();
  const x = ((e.clientX - rect.left) / rect.width) * 64;
  const y = ((e.clientY - rect.top) / rect.height) * 64;
  const a = ui.annotations[id];
  for (const k of ["pos", "neg"]) {
    const i = a[k].findIndex(([px, py]) => Math.hypot(px - x, py - y) < 2.5);
    if (i >= 0) { a[k].splice(i, 1); return redraw(id, cv); }
  }
  a[mode].push([+x.toFixed(1), +y.toFixed(1)]);
  redraw(id, cv);
}
function redraw(id, cv) {
  drawCandidate(cv, ui.server.round.candidates.find((c) => c.id === id));
  updateCount();
}
async function drawCandidate(cv, c) {
  const ctx = cv.getContext("2d");
  const [img, att] = await Promise.all([loadImg(c.image), loadImg(c.attention)]);
  const W = cv.width;
  ctx.imageSmoothingEnabled = false;
  ctx.globalAlpha = 1;
  ctx.drawImage(img, 0, 0, W, W);
  ctx.imageSmoothingEnabled = true;
  ctx.globalAlpha = ui.opacity;
  ctx.drawImage(att, 0, 0, W, W);
  ctx.globalAlpha = 1;
  const g = ui.server.step === "confirm" && ui.guidance?.images.find((x) => x.id === c.id);
  if (g) {
    for (const src of [g.negative_region, g.positive_region].filter(Boolean)) {
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(await loadImg(src), 0, 0, W, W);
    }
  }
  const a = ui.annotations[c.id];
  for (const [x, y] of a.pos) {
    ctx.beginPath(); ctx.arc(x * SCALE, y * SCALE, 7, 0, 7);
    ctx.fillStyle = "#22c55e"; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = "#fff"; ctx.stroke();
    ctx.fillStyle = "#fff"; ctx.font = "bold 12px system-ui"; ctx.textAlign = "center"; ctx.fillText("+", x * SCALE, y * SCALE + 4);
  }
  for (const [x, y] of a.neg) {
    ctx.beginPath(); ctx.arc(x * SCALE, y * SCALE, 7, 0, 7);
    ctx.fillStyle = "#ef4444"; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = "#fff"; ctx.stroke();
    ctx.fillStyle = "#fff"; ctx.font = "bold 12px system-ui"; ctx.textAlign = "center"; ctx.fillText("−", x * SCALE, y * SCALE + 4);
  }
}
function updateCount() {
  const ids = ui.server.round?.candidates.map((c) => c.id) || [];
  let p = 0, n = 0, imgs = 0;
  for (const id of ids) {
    const a = ui.annotations[id];
    if (!a) continue;
    p += a.pos.length; n += a.neg.length;
    if (a.pos.length || a.neg.length) imgs++;
  }
  $("#click-count").textContent = `${imgs} of ${ids.length} images annotated · ${p} focus · ${n} not-here clicks`;
}

// ---------- loss_1 + fine_tune_request_1 ----------
function renderConfirm() {
  const show = ui.server.step === "confirm" && ui.guidance;
  $("#confirm-card").classList.toggle("hidden", !show);
  $("#compute-guidance").classList.toggle("hidden", ui.server.step === "confirm");
  if (!show) return;
  $("#loss-total").textContent = ui.guidance.loss.toFixed(3);
  $("#loss-explain").innerHTML = `For each annotated image, the loss is the share of attention inside the red “not here” regions, plus the share of attention outside the green “focus” discs. Fine-tuning minimises cross-entropy + λ·loss, with λ = ${ui.guidance.guidance_weight}. It uses ${ui.guidance.images.length} newly annotated images${ui.server.settings.reuse_annotations && ui.server.n_annotated ? ` plus ${ui.server.n_annotated} from earlier rounds` : ""}.`;
}

function renderLog() {
  $("#log").textContent = ui.server.log.join("\n");
  $("#log").scrollTop = 1e9;
}

function render() {
  renderSteps(currentStep());
  renderClassifier();
  renderRound();
  renderCandidates();
  renderConfirm();
  renderLog();
  $("#start-round").textContent = ui.server.round ? "Re-select with these settings" : "Select informative images";
}

// ---------- actions ----------
$("#start-round").onclick = async () => {
  ui.server = await api("/api/round", readSettings(), "Computing attention maps, fitting the mixture, scoring images…");
  ui.guidance = null;
  render();
  loadDataset();
  $("#annotate-card").scrollIntoView({ behavior: "smooth" });
};
$("#compute-guidance").onclick = async () => {
  const anns = {};
  for (const c of ui.server.round.candidates) {
    const a = ui.annotations[c.id];
    if (a && (a.pos.length || a.neg.length)) anns[c.id] = a;
  }
  ui.guidance = await api("/api/guidance", { annotations: anns }, "Extracting regions and computing the guidance loss…");
  ui.server.step = "confirm";
  render();
  $("#confirm-card").scrollIntoView({ behavior: "smooth" });
};
$("#back-annotate").onclick = async () => {
  ui.server = await api("/api/finetune", { confirm: false });
  ui.guidance = null;
  render();
};
$("#finetune").onclick = async () => {
  ui.server = await api("/api/finetune", { confirm: true }, "Fine-tuning the classifier, then selecting new candidates…");
  ui.guidance = null;
  ui.annotations = {};
  render();
  loadDataset();
  window.scrollTo({ top: 0, behavior: "smooth" });
};
$("#mode").onclick = (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  ui.mode = b.dataset.mode;
  for (const x of $("#mode").children) x.classList.toggle("on", x === b);
};
$("#opacity").oninput = (e) => {
  ui.opacity = e.target.value / 100;
  document.querySelectorAll("#candidates canvas").forEach((cv, i) => drawCandidate(cv, ui.server.round.candidates[i]));
};
$("#ds-split").onchange = (e) => { ui.ds.split = e.target.value; ui.ds.offset = 0; loadDataset(); };
$("#ds-prev").onclick = () => { ui.ds.offset = Math.max(0, ui.ds.offset - ui.ds.limit); loadDataset(); };
$("#ds-next").onclick = () => { ui.ds.offset += ui.ds.limit; loadDataset(); };

(async function init() {
  ui.server = await api("/api/state");
  renderSettings();
  render();
  loadDataset();
})();
