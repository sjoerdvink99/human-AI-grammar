// System X front end. Names follow the design identifiers (patch_view, patch_filter, ...).
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const SVGNS = "http://www.w3.org/2000/svg";
const IMG_SIZE = 192;
const PALETTE = ["#2f6fed", "#e8710a", "#12a26b", "#c2185b", "#7b4fd6", "#8d6e63", "#00a5b5", "#9e9d24"];

let S = null;                       // server state
const ui = {
  patch_filter: { gt: [], pred: [], correctness: "all", region: null },
  filtered_patches: null,
  selected_examples: {},            // patch id -> "positive" | "negative"
  concept: null,                    // active concept name
  verdicts: {},                     // candidate id -> "positive" | "negative"
};
let wasBusy = false;

async function api(path, body) {
  const r = await fetch(path, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}
const colorOf = (cls) => PALETTE[S.classes.indexOf(cls) % PALETTE.length];
const patchById = () => Object.fromEntries(S.patches.map((p) => [p.id, p]));
const el = (tag, attrs = {}, ...kids) => {
  const e = tag.startsWith("svg:") ? document.createElementNS(SVGNS, tag.slice(4)) : document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (v !== null && v !== undefined && v !== false) e.setAttribute(k, v);
  }
  for (const k of kids.flat()) if (k !== null && k !== undefined) e.append(k);
  return e;
};

// ------------------------------------------------------------ boot, tabs, job status
$$("#tabs button").forEach((b) => b.addEventListener("click", () => {
  $$("#tabs button").forEach((x) => x.classList.toggle("active", x === b));
  $$(".tab").forEach((t) => t.classList.toggle("active", t.id === "tab-" + b.dataset.tab));
}));

async function refresh() {
  S = await api("/api/state");
  const names = Object.keys(S.concepts);
  if (!names.includes(ui.concept)) ui.concept = names[names.length - 1] || null;
  renderAll();
}

async function pollJob() {
  try {
    const job = await api("/api/job");
    const j = $("#job");
    j.className = job.busy ? "busy" : job.error ? "error" : "";
    j.textContent = job.busy ? job.message : job.error ? "⚠ " + job.error : job.message === "idle" ? "" : job.message;
    j.title = (job.log || []).join("\n");
    $$("button.primary").forEach((b) => (b.disabled = job.busy && b.id !== "apply-filter" && b.id !== "get-candidates"));
    if (wasBusy && !job.busy) await refresh();
    wasBusy = job.busy;
  } catch (e) { /* server restarting */ }
  setTimeout(pollJob, 1500);
}

function renderAll() {
  renderOverview();
  renderPatchView();
  renderFilterForm();
  renderFiltered();
  $$(".concept-select").forEach((sel) => {
    sel.replaceChildren(...Object.keys(S.concepts).map((n) => el("option", { value: n, selected: n === ui.concept ? "" : null }, n)));
  });
  renderConcept();
  renderAnalysis();
  renderComparison();
}

// ------------------------------------------------------------ process 1 + 2
$("#run-p1").addEventListener("click", async () => { await api("/api/run", {}); wasBusy = true; });

function renderOverview() {
  $("#run-p1").textContent = S.images.length ? "Re-run model_1 (uses cache)" : "Run model_1 on dataset";
  $("#image-gallery").replaceChildren(...S.images.map((im) => el("figure", { class: im.pred && im.pred !== im.gt ? "wrong" : "" },
    el("img", { src: im.url, loading: "lazy" }),
    el("figcaption", {}, "gt ", el("span", { style: `color:${colorOf(im.gt)}` }, im.gt), " · pred ", el("b", {}, im.pred || "…")))));
  const mm = S.model_metrics;
  if (!mm) { $("#model-summary").textContent = "Run process 1 first."; $("#model-metrics").replaceChildren(); return; }
  // model_summary_1: grouped bars per class (tool_2 translate of model_metrics_1)
  const W = 350, H = 180, pad = 26, groups = mm.rows.length, gw = (W - pad) / groups;
  const keys = [["precision", "#2f6fed"], ["recall", "#12a26b"], ["f1", "#e8710a"]];
  const svg = el("svg:svg", { width: W, height: H + 40 });
  for (let t = 0; t <= 1; t += 0.5) {
    const y = H - t * (H - 10);
    svg.append(el("svg:line", { x1: pad, x2: W, y1: y, y2: y, stroke: "#e5e7eb" }), el("svg:text", { x: 2, y: y + 4, "font-size": 10, fill: "#888" }, t.toFixed(1)));
  }
  mm.rows.forEach((r, i) => keys.forEach(([k, c], j) => {
    const h = r[k] * (H - 10), x = pad + i * gw + 6 + j * (gw - 12) / 3;
    svg.append(el("svg:rect", { x, y: H - h, width: (gw - 12) / 3 - 2, height: h, fill: c }, el("svg:title", {}, `${r.class} ${k}: ${r[k]}`)));
    if (j === 1) svg.append(el("svg:text", { x: x + 2, y: H + 14, "font-size": 11, "text-anchor": "middle" }, r.class));
  }));
  keys.forEach(([k, c], j) => svg.append(el("svg:rect", { x: pad + j * 90, y: H + 24, width: 10, height: 10, fill: c }), el("svg:text", { x: pad + j * 90 + 14, y: H + 33, "font-size": 11 }, k)));
  $("#model-summary").replaceChildren(el("div", {}, el("b", {}, `Accuracy ${(mm.accuracy * 100).toFixed(1)}%`), ` on ${S.images.length} images`), svg);
  $("#model-metrics").replaceChildren(
    el("tr", {}, ...["class", "precision", "recall", "F1", "n"].map((h) => el("th", {}, h))),
    ...mm.rows.map((r) => el("tr", {}, el("td", {}, r.class), el("td", {}, r.precision), el("td", {}, r.recall), el("td", {}, r.f1), el("td", {}, r.support))));
}

// ------------------------------------------------------------ tooltip
function tip(e, p, extra = "") {
  const t = $("#tooltip");
  if (!p) { t.style.display = "none"; return; }
  t.replaceChildren(el("img", { src: p.url }), el("div", {}, `gt ${p.gt} · pred ${p.pred}`), extra ? el("div", {}, extra) : null);
  t.style.display = "block"; t.style.left = e.clientX + 14 + "px"; t.style.top = e.clientY + 10 + "px";
}

// ------------------------------------------------------------ scatter used by patch_view_1 and scored_view_1
function scatter(svg, { color, cls, onBrush }) {
  const W = +svg.getAttribute("width"), H = +svg.getAttribute("height"), m = 12;
  svg.replaceChildren();
  if (!S.patches.length || !S.patches[0].xy) { svg.append(el("svg:text", { x: 20, y: 30 }, "Run process 1 first.")); return; }
  const sx = (x) => m + x * (W - 2 * m), sy = (y) => m + y * (H - 2 * m);
  for (const p of S.patches) {
    svg.append(el("svg:circle", { cx: sx(p.xy[0]), cy: sy(p.xy[1]), r: 5, fill: color(p), class: cls(p),
      onmousemove: (e) => tip(e, p, p._extra), onmouseleave: (e) => tip(e, null) }));
  }
  if (!onBrush) return;
  let start = null, rect = null;
  const pt = (e) => { const b = svg.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  svg.onmousedown = (e) => { start = pt(e); rect?.remove(); rect = el("svg:rect", { fill: "rgba(47,111,237,.12)", stroke: "#2f6fed", "stroke-dasharray": "4 3" }); svg.append(rect); };
  svg.onmousemove = (e) => {
    if (!start) return;
    const [x, y] = pt(e);
    rect.setAttribute("x", Math.min(x, start[0])); rect.setAttribute("y", Math.min(y, start[1]));
    rect.setAttribute("width", Math.abs(x - start[0])); rect.setAttribute("height", Math.abs(y - start[1]));
  };
  svg.onmouseup = (e) => {
    if (!start) return;
    const [x, y] = pt(e), inv = (v, L) => (v - m) / (L - 2 * m);
    const small = Math.abs(x - start[0]) < 4 && Math.abs(y - start[1]) < 4;
    onBrush(small ? null : [inv(Math.min(x, start[0]), W), inv(Math.min(y, start[1]), H), inv(Math.max(x, start[0]), W), inv(Math.max(y, start[1]), H)]);
    start = null;
  };
}

// ------------------------------------------------------------ process 3
function renderPatchView() {
  const inFilter = ui.filtered_patches ? new Set(ui.filtered_patches) : null;
  $("#pv-legend").replaceChildren(...S.classes.map((c) => el("span", {}, el("i", { style: `background:${colorOf(c)}` }), c)));
  scatter($("#patch-view"), {
    color: (p) => colorOf(p.gt),
    cls: (p) => [p.gt !== p.pred ? "wrong" : "", inFilter && !inFilter.has(p.id) ? "dim" : "",
      ui.selected_examples[p.id] ? "labeled-" + ui.selected_examples[p.id] : ""].join(" "),
    onBrush: (region) => { ui.patch_filter.region = region; renderFilterForm(); applyFilter(); },
  });
}

function renderFilterForm() {
  const f = ui.patch_filter;
  const checks = (key, title) => el("fieldset", {}, el("legend", {}, title), ...S.classes.map((c) => el("label", {},
    el("input", { type: "checkbox", checked: f[key].includes(c) ? "" : null,
      onchange: (e) => { f[key] = e.target.checked ? [...f[key], c] : f[key].filter((x) => x !== c); } }), " " + c)));
  $("#filter-form").replaceChildren(
    checks("gt", "ground truth (none = all)"),
    checks("pred", "predicted (none = all)"),
    el("fieldset", {}, el("legend", {}, "correctness"), ...["all", "correct", "wrong"].map((v) => el("label", {},
      el("input", { type: "radio", name: "corr", checked: f.correctness === v ? "" : null, onchange: () => (f.correctness = v) }), " " + v))),
    el("fieldset", {}, el("legend", {}, "region"), f.region ? el("span", {}, "brushed ", el("button", { class: "ghost", onclick: () => { f.region = null; renderFilterForm(); applyFilter(); } }, "clear")) : el("span", { class: "hint" }, "drag on the view")),
  );
}

async function applyFilter() {
  const r = await api("/api/filter", { patch_filter: ui.patch_filter });
  ui.filtered_patches = r.filtered_patches;
  renderPatchView(); renderFiltered();
}
$("#apply-filter").addEventListener("click", applyFilter);

function patchTile(p, { onclick, label, score } = {}) {
  return el("div", { class: "p " + (label || ""), title: `${p.id}\ngt ${p.gt} · pred ${p.pred}`, onclick },
    el("img", { src: p.url, loading: "lazy" }), score !== undefined ? el("span", { class: "s" }, score.toFixed(2)) : null);
}

function renderFiltered() {
  const idx = patchById();
  const ids = ui.filtered_patches || [];
  $("#filter-count").textContent = ui.filtered_patches ? `${ids.length} patches` : "";
  const toggle = (id, e) => {
    const want = e.shiftKey ? "negative" : "positive";
    if (ui.selected_examples[id] === want) delete ui.selected_examples[id]; else ui.selected_examples[id] = want;
    renderFiltered(); renderPatchView();
  };
  $("#filtered").replaceChildren(...ids.slice(0, 400).map((id) => patchTile(idx[id], { label: ui.selected_examples[id], onclick: (e) => toggle(id, e) })));
  const sel = Object.entries(ui.selected_examples);
  $("#sel-count").textContent = `${sel.filter(([, v]) => v === "positive").length} positive, ${sel.filter(([, v]) => v === "negative").length} negative`;
  $("#selected").replaceChildren(...sel.map(([id, l]) => patchTile(idx[id], { label: l, onclick: (e) => toggle(id, e) })));
}

$("#create-concept").addEventListener("click", async () => {
  $("#concept-err").textContent = "";
  const name = $("#concept-name").value.trim();
  try {
    await api("/api/concept/assign", { concept_name: name, concept_labels: ui.selected_examples });
    ui.concept = name; ui.selected_examples = {}; $("#concept-name").value = "";
    wasBusy = true; await refresh();
    $('#tabs button[data-tab="concept"]').click();
  } catch (e) { $("#concept-err").textContent = e.message; }
});

// ------------------------------------------------------------ process 4
$$(".concept-select").forEach((sel) => sel.addEventListener("change", () => { ui.concept = sel.value; ui.verdicts = {}; renderAll(); }));
const C = () => (ui.concept ? S.concepts[ui.concept] : null);
const lastRound = () => C()?.rounds?.at(-1);
const scoreColor = (s) => `rgb(${Math.round(225 - 42 * s)},${Math.round(228 - 200 * s)},${Math.round(235 - 207 * s)})`;   // light grey -> deep red

function renderConcept() {
  const c = C();
  $("#concept-empty").style.display = c ? "none" : "block";
  $("#concept-body").style.display = c ? "flex" : "none";
  if (!c) return;
  const r = lastRound();
  $("#retrain").style.display = r ? "none" : "inline-block";
  $("#round-info").textContent = r ? `round ${r.round}: ${r.n_pos}+ / ${r.n_neg}− labeled, ${r.n_aug} augmented` : "training…";
  const scores = r ? Object.fromEntries(S.patches.map((p, i) => [p.id, r.scores[i]])) : {};
  S.patches.forEach((p) => (p._extra = r ? `concept score ${scores[p.id].toFixed(2)}` : ""));
  scatter($("#scored-view"), {
    color: (p) => (r ? scoreColor(scores[p.id]) : "#ccc"),
    cls: (p) => (c.labels[p.id] ? "labeled-" + c.labels[p.id] : ""),
  });
  // histogram of concept_scores_1 with the confidence range shaded
  const bins = Array(20).fill(0);
  if (r) r.scores.forEach((s) => bins[Math.min(19, Math.floor(s * 20))]++);
  const max = Math.max(1, ...bins), W = 520, H = 70;
  const lo = +$("#cf-min").value, hi = +$("#cf-max").value;
  const hist = el("svg:svg", { width: W, height: H + 16 },
    el("svg:rect", { x: lo * W, y: 0, width: (hi - lo) * W, height: H, fill: "rgba(47,111,237,.10)" }),
    ...bins.map((b, i) => el("svg:rect", { x: i * W / 20 + 1, y: H - (b / max) * H, width: W / 20 - 2, height: (b / max) * H, fill: scoreColor(i / 19) }, el("svg:title", {}, `${(i / 20).toFixed(2)}–${((i + 1) / 20).toFixed(2)}: ${b}`))),
    el("svg:text", { x: 0, y: H + 13, "font-size": 10 }, "0"), el("svg:text", { x: W - 8, y: H + 13, "font-size": 10 }, "1"),
    el("svg:text", { x: W / 2 - 40, y: H + 13, "font-size": 10, fill: "#666" }, "concept score"));
  $("#score-hist").replaceChildren(hist);
  $("#rounds").replaceChildren(el("div", { class: "rounds-list" }, ...c.rounds.slice().reverse().map((rd) => el("div", {},
    el("b", {}, `Round ${rd.round}`), ` (${rd.time}) — ${rd.n_pos} positive, ${rd.n_neg} negative, ${rd.n_aug} augmented patches; top weights: `,
    topWeights(rd.extractor), el("div", { class: "aug-strip" }, ...rd.augmented.slice(0, 16).map((u) => el("img", { src: u })))))));
  // candidates
  const idx = patchById();
  const cand = c.candidates?.ids || [];
  $("#candidates").replaceChildren(...(cand.length ? cand.map((id) => {
    const v = ui.verdicts[id];
    const set = (val) => { ui.verdicts[id] = ui.verdicts[id] === val ? undefined : val; renderConcept(); };
    return el("div", { class: "p " + (v || "") }, el("img", { src: idx[id].url, title: `${id}\nscore ${scores[id].toFixed(2)}` }),
      el("div", { class: "btns" }, el("button", { onclick: () => set("positive") }, "✓"), el("button", { onclick: () => set("negative") }, "✗")));
  }) : [el("span", { class: "hint" }, c.candidates ? "No patches in this range." : "Set a confidence range and press “Show candidate patches”.")]));
  $("#judgments").replaceChildren(el("div", { class: "judgments-list" }, ...c.judgments.slice().reverse().map((j) => el("div", {},
    el("b", {}, `after round ${j.round}: `), j.concept_judgment || el("i", {}, "(no text)"),
    ` — ${Object.values(j.verdicts).filter((v) => v === "positive").length}✓ ${Object.values(j.verdicts).filter((v) => v === "negative").length}✗`))));
}

function topWeights(ex) {
  return ex.w.map((w, i) => [w, S.attributes[i]]).sort((a, b) => Math.abs(b[0]) - Math.abs(a[0])).slice(0, 4)
    .map(([w, a]) => `${a} ${w > 0 ? "+" : ""}${w.toFixed(2)}`).join(", ");
}

["#cf-min", "#cf-max"].forEach((s) => $(s).addEventListener("input", () => { $(s + "-v").textContent = $(s).value; if (S) renderConcept(); }));

$("#get-candidates").addEventListener("click", async () => {
  if (!lastRound()) return;
  const confidence_filter = { min: +$("#cf-min").value, max: +$("#cf-max").value, onlyUnlabeled: $("#cf-unlabeled").checked, limit: +$("#cf-limit").value };
  const r = await api(`/api/concept/${encodeURIComponent(ui.concept)}/candidates`, { confidence_filter });
  S.concepts[ui.concept].candidates = r; ui.verdicts = {};
  renderConcept();
});

$("#judge").addEventListener("click", async () => {
  $("#judge-err").textContent = "";
  const verdicts = Object.fromEntries(Object.entries(ui.verdicts).filter(([, v]) => v));
  if (!Object.keys(verdicts).length && !$("#concept-judgment").value.trim()) { $("#judge-err").textContent = "Judge at least one candidate."; return; }
  try {
    await api(`/api/concept/${encodeURIComponent(ui.concept)}/judge`, { verdicts, concept_judgment: $("#concept-judgment").value });
    ui.verdicts = {}; $("#concept-judgment").value = ""; wasBusy = true; await refresh();
  } catch (e) { $("#judge-err").textContent = e.message; }
});
$("#retrain").addEventListener("click", async () => { await api(`/api/concept/${encodeURIComponent(ui.concept)}/train`, {}); wasBusy = true; });

// ------------------------------------------------------------ process 5
$("#an-th").addEventListener("input", () => ($("#an-th-v").textContent = $("#an-th").value));
$("#analyze").addEventListener("click", async () => {
  if (!lastRound()) return;
  await api(`/api/concept/${encodeURIComponent(ui.concept)}/analyze`, { threshold: +$("#an-th").value });
  await refresh();
});

function matrix(m, { diverging = false, title = "" } = {}) {
  const max = Math.max(1, ...m.flat().map(Math.abs));
  // diverging: green = model_3 better (more on the diagonal, fewer off it), red = worse
  const good = (v, i, j) => (i === j ? v : -v);
  const bg = (v, i, j) => diverging ? (v === 0 ? "#f5f5f5" : good(v, i, j) > 0 ? `rgba(18,162,107,${0.15 + 0.75 * Math.abs(v) / max})` : `rgba(198,40,40,${0.15 + 0.75 * Math.abs(v) / max})`)
    : `rgba(47,111,237,${v ? 0.1 + 0.85 * v / max : 0.03})`;
  return el("div", {}, title ? el("h3", {}, title) : null, el("table", { class: "matrix" },
    el("tr", {}, el("th", {}, "gt \\ pred"), ...S.classes.map((c) => el("th", {}, c))),
    ...m.map((row, i) => el("tr", {}, el("th", {}, S.classes[i]), ...row.map((v, j) => el("td", {
      style: `background:${bg(v, i, j)};${i === j ? "font-weight:700" : ""}`, title: `gt ${S.classes[i]} → pred ${S.classes[j]}: ${v}` }, diverging && v > 0 ? "+" + v : v))))));
}

function renderAnalysis() {
  const c = C(), a = c?.analysis;
  $("#analysis-body").style.display = a ? "flex" : "none";
  if (!a) return;
  const ims = Object.fromEntries(S.images.map((i) => [i.id, i]));
  $("#an-count").textContent = `${a.concept_images.length} images, ${a.concept_patches.length} patches ≥ ${a.threshold} (extractor round ${a.round})`;
  $("#concept-images").replaceChildren(...a.concept_images.map((ci) => {
    const im = ims[ci.id];
    const pct = (v) => `${(v / IMG_SIZE) * 100}%`;
    return el("figure", { class: im.gt !== im.pred ? "wrong" : "" },
      el("div", { class: "imgwrap" }, el("img", { src: im.url }),
        ...ci.boxes.map(([x0, y0, x1, y1]) => el("div", { class: "box", style: `left:${pct(x0)};top:${pct(y0)};width:${pct(x1 - x0)};height:${pct(y1 - y0)}` }))),
      el("figcaption", {}, `gt ${im.gt} · pred `, el("b", {}, im.pred)));
  }));
  // tcav_scores_1: bars score vs baseline
  const W = 350, rowH = 26;
  const svg = el("svg:svg", { width: W, height: a.tcav_scores.length * rowH + 24 });
  a.tcav_scores.forEach((t, i) => {
    const y = i * rowH + 4, bw = W - 140;
    svg.append(el("svg:text", { x: 0, y: y + 14, "font-size": 12 }, t.class),
      el("svg:rect", { x: 80, y, width: bw * t.score, height: 10, fill: colorOf(t.class) }, el("svg:title", {}, `share of images predicted ${t.class} that contain the concept: ${t.score}`)),
      el("svg:rect", { x: 80, y: y + 11, width: bw * t.baseline, height: 6, fill: "#bbb" }, el("svg:title", {}, `share of images that truly are ${t.class} that contain the concept: ${t.baseline}`)),
      el("svg:text", { x: 86 + bw, y: y + 12, "font-size": 11 }, `${t.score.toFixed(2)} / ${t.baseline.toFixed(2)}`));
  });
  svg.append(el("svg:text", { x: 0, y: a.tcav_scores.length * rowH + 18, "font-size": 10, fill: "#666" }, "colour = predicted as class · grey = ground-truth class"));
  $("#tcav").replaceChildren(svg);
  $("#confusion").replaceChildren(matrix(a.confusion_matrix));
  if (document.activeElement !== $("#diagnosis")) $("#diagnosis").value = c.diagnosis || "";
}

$("#save-diagnosis").addEventListener("click", async () => {
  await api(`/api/concept/${encodeURIComponent(ui.concept)}/diagnosis`, { diagnosis: $("#diagnosis").value });
  S.concepts[ui.concept].diagnosis = $("#diagnosis").value;
  $("#diag-saved").textContent = "saved " + new Date().toLocaleTimeString();
});

// ------------------------------------------------------------ process 6
$("#compare").addEventListener("click", async () => {
  $("#cmp-err").textContent = "";
  const model = $("#cmp-custom").value.trim() || $("#cmp-model").value;
  try { await api(`/api/concept/${encodeURIComponent(ui.concept)}/compare`, { comparison_model: { model } }); wasBusy = true; }
  catch (e) { $("#cmp-err").textContent = e.message; }
});

function renderComparison() {
  const c = C(), a = c?.analysis, cmp = c?.comparison;
  if (!cmp || !a) {
    $("#comparison-view").replaceChildren(el("div", { class: "card hint" }, a ? "No comparison yet." : "Analyse the concept on tab 4 first."));
    $("#cmp-judgment").value = ""; return;
  }
  const acc = (m) => { const t = m.flat().reduce((x, y) => x + y, 0); return t ? (m.reduce((s, r, i) => s + r[i], 0) / t * 100).toFixed(0) + "%" : "–"; };
  $("#comparison-view").replaceChildren(
    el("div", { class: "card" }, matrix(a.confusion_matrix, { title: `model_1 (${S.models.model_1}) — accuracy ${acc(a.confusion_matrix)}` })),
    el("div", { class: "card" }, matrix(cmp.other_confusion_matrix, { title: `model_3 (${cmp.comparison_model.model}) — accuracy ${acc(cmp.other_confusion_matrix)}` })),
    el("div", { class: "card" }, matrix(cmp.difference_matrix, { diverging: true, title: "difference (model_3 − model_1)" }),
      el("p", { class: "hint" }, "Green = model_3 better (more correct on the diagonal, fewer errors off it); red = worse.")));
  if (document.activeElement !== $("#cmp-judgment")) $("#cmp-judgment").value = cmp.judgment || "";
}

$("#save-cmp").addEventListener("click", async () => {
  await api(`/api/concept/${encodeURIComponent(ui.concept)}/comparison_judgment`, { comparison_judgment: $("#cmp-judgment").value });
  $("#cmp-saved").textContent = "saved " + new Date().toLocaleTimeString();
});

refresh().then(pollJob);
