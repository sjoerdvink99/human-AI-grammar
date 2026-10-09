// System X frontend. Each view implements the human steps of one process of design.json.
const $ = (sel, el = document) => el.querySelector(sel);
const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (v === true) el.setAttribute(k, "");
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  for (const k of kids.flat()) if (k != null) el.append(k.nodeType ? k : document.createTextNode(k));
  return el;
};
const SVGNS = "http://www.w3.org/2000/svg";
const s = (tag, attrs = {}, ...kids) => {
  const el = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  for (const k of kids.flat()) if (k != null) el.append(k.nodeType ? k : document.createTextNode(k));
  return el;
};
const CLUSTER_COLORS = ["#2f6fde", "#d9822b", "#2e9e5b", "#c93c3c", "#8a55c9", "#1a9aa8", "#b5527f", "#7a8b2a", "#555f6d", "#e0b020"];

async function api(method, url, body) {
  const opt = { method, headers: {} };
  if (body instanceof FormData) opt.body = body;
  else if (body !== undefined) { opt.body = JSON.stringify(body); opt.headers["Content-Type"] = "application/json"; }
  const r = await fetch(url, opt);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.detail || r.statusText);
  return data;
}

function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), 6000);
}

// Run a backend job (model steps are generative/slow): shows a loading state, polls, reloads state.
async function runJob(url, body, label) {
  const box = $("#job"); box.hidden = false; $("#job-text").textContent = label;
  try {
    const job = await api("POST", url, body);
    while (true) {
      await new Promise(r => setTimeout(r, 800));
      const j = await api("GET", `/api/jobs/${job.id}`);
      $("#job-text").textContent = `${label} — ${j.progress || "working…"}`;
      if (j.status === "done") return j.result;
      if (j.status === "error") throw new Error(j.error);
    }
  } finally { box.hidden = true; }
}

// ------------------------------------------------------------------ app state
const ui = {
  step: 0,
  state: null,
  lasso: [],                   // lasso_region_1 (data coords)
  selectedClusterImages: [],   // selected_cluster_images_1
  sampled: [],                 // sampled_images_1
  seed: null,                  // seed_image_1
  related: [],                 // related_images_1
  histFilter: null,
};
const crop = id => ui.state.object_crops.find(c => c.id === id);
const url = id => "/data/" + crop(id).file;
const active = () => ui.state.classes[ui.state.active_class] || null;

async function reload() {
  ui.state = await api("GET", "/api/state");
  renderHeader(); renderNav(); renderView();
}

function tile(id, { badge, left, cls = "", onclick, title } = {}) {
  return h("div", { class: `tile ${cls} ${onclick ? "clickable" : ""}`, onclick, title: title || id },
    h("img", { src: url(id), loading: "lazy" }),
    badge != null ? h("span", { class: "badge" }, badge) : null,
    left != null ? h("span", { class: "badge left" }, left) : null);
}
const gallery = (ids, opts = () => ({})) =>
  ids.length ? h("div", { class: "gallery" }, ids.map(i => tile(i, opts(i)))) : h("p", { class: "empty" }, "Nothing here yet.");

// ------------------------------------------------------------------ header / nav
const STEPS = [
  ["Detect & recognise", "process 1", viewDetect, s => s.unknown_images.length > 0],
  ["Explore clusters", "process 2 · lasso", viewClusters, s => !!s.clusters],
  ["Seed search", "process 3 · find similar", viewSeed, () => false],
  ["Feature phrases", "process 4 · LLM", viewPhrases, s => (active()?.selected_phrases || []).length > 0],
  ["Curate examples", "process 5 · similarity", viewCurate, s => (active()?.curated_simple || []).length > 0],
  ["Tune prompts", "process 6 · train", viewTrain, s => !!active()?.tuned_text_prompts],
  ["Evaluate", "process 7", viewEvaluate, s => (active()?.performance_metrics || []).length > 0],
];

function renderHeader() {
  const sel = $("#active-class");
  sel.innerHTML = "";
  const names = Object.keys(ui.state.classes);
  if (!names.length) sel.append(h("option", {}, "— none yet —"));
  for (const n of names) sel.append(h("option", { value: n, selected: n === ui.state.active_class }, n));
  sel.disabled = !names.length;
}
$("#active-class").addEventListener("change", async e => {
  await api("POST", "/api/classes/active", { name: e.target.value }); reload();
});
$("#reset").addEventListener("click", async () => {
  if (!confirm("Delete all project state?")) return;
  await api("DELETE", "/api/project"); Object.assign(ui, { lasso: [], selectedClusterImages: [], sampled: [], seed: null, related: [] }); reload();
});

function renderNav() {
  const nav = $("#steps"); nav.innerHTML = "";
  STEPS.forEach(([title, sub, , done], i) => nav.append(
    h("button", { class: `${i === ui.step ? "active" : ""} ${done(ui.state) ? "done" : ""}`, onclick: () => { ui.step = i; renderNav(); renderView(); } },
      `${i + 1}. ${title}`, h("small", {}, sub))));
}
function renderView() {
  const v = $("#view"); v.innerHTML = "";
  STEPS[ui.step][2](v);
}
const needClass = v => {
  if (active()) return false;
  v.append(h("p", { class: "empty" }, "No class yet. Name a new class in step 2 (clusters) or step 3 (seed search) first."));
  return true;
};
const act = fn => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message); } };

// ------------------------------------------------------------------ process 1
function viewDetect(v) {
  const st = ui.state;
  const vocab = h("input", { type: "text", value: st.known_vocabulary.join(", ") });
  const files = h("input", { type: "file", multiple: true, accept: "image/*" });
  v.append(
    h("h2", {}, "1 · Detect and recognise objects"),
    h("p", { class: "lead" }, "model_1 extracts objects from the source images; model_2 assigns each a label from the known vocabulary or 'unknown'; unknown objects are kept and embedded by model_2."),
    h("div", { class: "card" }, h("h3", {}, "Source images"),
      h("div", { class: "row" },
        h("button", { class: "ghost", onclick: act(async () => { await api("POST", "/api/sources/demo"); ui.lasso = []; reload(); }) }, "Generate demo scenes"),
        files,
        h("button", { class: "ghost", onclick: act(async () => {
          if (!files.files.length) return toast("Choose image files first.");
          const fd = new FormData(); for (const f of files.files) fd.append("files", f);
          await api("POST", "/api/sources/upload", fd); reload();
        }) }, "Upload"),
        h("span", { class: "muted" }, `${st.source_images.length} images`)),
      h("div", { class: "row", style: "margin-top:10px" },
        h("label", { class: "muted" }, "Known vocabulary (model_2 assign)"), vocab,
        h("button", { disabled: !st.source_images.length, onclick: act(async () => {
          await api("PUT", "/api/vocabulary", { known_vocabulary: vocab.value.split(",") });
          await runJob("/api/p1/run", undefined, "Detecting & recognising");
          await api("POST", "/api/p2/cluster", {}).catch(() => {});
          reload();
        }) }, st.object_crops.length ? "Re-run process 1" : "Run process 1"))),
  );
  const srcCard = h("div", { class: "card" }, h("h3", {}, `Detections (${st.object_crops.length} objects)`));
  const grid = h("div", { class: "sources" });
  for (const src of st.source_images) {
    const svg = s("svg", { viewBox: "0 0 1 1", preserveAspectRatio: "none" });
    for (const c of st.object_crops.filter(c => c.source_id === src.id)) {
      const lab = st.recognition_labels[c.id]?.label || "?";
      const color = lab === "unknown" ? "#d9822b" : "#2e9e5b";
      const [x0, y0, x1, y1] = c.box;
      svg.append(s("rect", { x: x0, y: y0, width: x1 - x0, height: y1 - y0, fill: "none", stroke: color, "stroke-width": 2, "vector-effect": "non-scaling-stroke" }));
    }
    grid.append(h("div", { class: "source" }, h("img", { src: "/data/" + src.file }), svg));
  }
  srcCard.append(st.source_images.length ? grid : h("p", { class: "empty" }, "Generate demo scenes or upload images."),
    h("p", { class: "legend" }, "Green = recognised as a known class, orange = unknown."));
  v.append(srcCard);
  const known = st.object_crops.filter(c => st.recognition_labels[c.id] && st.recognition_labels[c.id].label !== "unknown").map(c => c.id);
  v.append(h("div", { class: "card" }, h("h3", {}, `Recognised as known (${known.length})`),
    gallery(known, id => ({ badge: st.recognition_labels[id].label }))));
  v.append(h("div", { class: "card" }, h("h3", {}, `Unknown objects (${st.unknown_images.length}) — embedded: ${Object.keys(st.unknown_embeddings).length}`),
    gallery(st.unknown_images)));
}

// ------------------------------------------------------------------ process 2
const W = 520, M = 26;
const toScreen = ([x, y]) => [M + (x + 1) / 2 * (W - 2 * M), M + (1 - (y + 1) / 2) * (W - 2 * M)];
const toData = ([sx, sy]) => [((sx - M) / (W - 2 * M)) * 2 - 1, 1 - ((sy - M) / (W - 2 * M)) * 2];

function viewClusters(v) {
  const st = ui.state;
  const kIn = h("input", { type: "number", min: 2, max: 12, value: st.clusters?.k || 4, style: "width:70px" });
  v.append(h("h2", {}, "2 · Explore clusters of unknown objects"),
    h("p", { class: "lead" }, "tool_1 clusters the unknown embeddings and projects them to 2-D. Draw a lasso around a group, check the selected images, and name the new class."),
    h("div", { class: "row card" }, h("label", { class: "muted" }, "clusters k"), kIn,
      h("button", { class: "ghost", disabled: !Object.keys(st.unknown_embeddings).length, onclick: act(async () => {
        await api("POST", "/api/p2/cluster", { k: +kIn.value }); ui.lasso = []; ui.selectedClusterImages = []; reload();
      }) }, st.clusters ? "Re-cluster" : "Cluster")));
  if (!st.clusters) { v.append(h("p", { class: "empty" }, "Run process 1, then cluster.")); return; }

  // cluster_overview_1 — scatter of thumbnails
  const svg = s("svg", { class: "scatter", width: W, height: W, viewBox: `0 0 ${W} ${W}` });
  const sel = new Set(ui.selectedClusterImages);
  const assignedTo = {};
  for (const [n, c] of Object.entries(st.classes)) for (const i of c.assigned_images) assignedTo[i] = n;
  for (const [id, xy] of Object.entries(st.clusters.coords)) {
    const [x, y] = toScreen(xy); const col = CLUSTER_COLORS[st.clusters.memberships[id] % CLUSTER_COLORS.length];
    const g = s("g", {}, s("title", {}, `cluster ${st.clusters.memberships[id]}${assignedTo[id] ? " · " + assignedTo[id] : ""}`));
    g.append(s("rect", { x: x - 17, y: y - 17, width: 34, height: 34, rx: 4, fill: "#fff", stroke: sel.has(id) ? "#111" : col, "stroke-width": sel.has(id) ? 4 : 2.5 }));
    g.append(s("image", { href: url(id), x: x - 15, y: y - 15, width: 30, height: 30, opacity: assignedTo[id] ? 0.4 : 1 }));
    svg.append(g);
  }
  const path = s("polygon", { points: ui.lasso.map(p => toScreen(p).join(",")).join(" "), fill: "rgba(47,111,222,.1)", stroke: "#2f6fde", "stroke-dasharray": "4 3" });
  svg.append(path);
  let drawing = null;
  const pt = e => { const r = svg.getBoundingClientRect(); return [(e.clientX - r.left) * W / r.width, (e.clientY - r.top) * W / r.height]; };
  svg.addEventListener("pointerdown", e => { drawing = [pt(e)]; svg.setPointerCapture(e.pointerId); });
  svg.addEventListener("pointermove", e => { if (!drawing) return; drawing.push(pt(e)); path.setAttribute("points", drawing.map(p => p.join(",")).join(" ")); });
  svg.addEventListener("pointerup", act(async () => {
    if (!drawing) return;
    ui.lasso = drawing.map(toData); drawing = null;   // lasso_region_1
    const r = await api("POST", "/api/p2/lasso", { lasso_region: ui.lasso });  // tool_2 select
    ui.selectedClusterImages = r.selected_cluster_images; renderView();
  }));

  const name = h("input", { type: "text", placeholder: "new class name, e.g. fish" });
  const right = h("div", {},
    h("div", { class: "card" }, h("h3", {}, `Selected images (${ui.selectedClusterImages.length})`), gallery(ui.selectedClusterImages)),
    h("div", { class: "card" }, h("h3", {}, "Name this class"),
      h("div", { class: "row" }, name, h("button", { disabled: !ui.selectedClusterImages.length, onclick: act(async () => {
        await api("POST", "/api/assign", { class_name: name.value, image_ids: ui.selectedClusterImages, via: "cluster" });
        ui.lasso = []; ui.selectedClusterImages = []; await reload();
      }) }, "Assign class name")),
      h("p", { class: "muted" }, "Faded thumbnails already belong to a named class.")));
  v.append(h("div", { class: "two" }, h("div", {}, svg, h("p", { class: "legend" }, "Border colour = cluster. Drag to draw a lasso.")), right));
}

// ------------------------------------------------------------------ process 3
function viewSeed(v) {
  const st = ui.state;
  const k = h("input", { type: "number", min: 1, max: 40, value: 10, style: "width:70px" });
  v.append(h("h2", {}, "3 · Seed search"),
    h("p", { class: "lead" }, "tool_2 samples unknown images; pick one as a seed, tool_2 finds related images by embedding similarity, then name the class."),
    h("div", { class: "card" }, h("h3", {}, "Sampled images"),
      h("div", { class: "row", style: "margin-bottom:10px" },
        h("button", { class: "ghost", disabled: !Object.keys(st.unknown_embeddings).length, onclick: act(async () => {
          ui.sampled = (await api("POST", "/api/p3/sample", { n: 16 })).sampled_images; ui.seed = null; ui.related = []; renderView();
        }) }, ui.sampled.length ? "Sample again" : "Sample images"),
        h("label", { class: "muted" }, "neighbours"), k),
      gallery(ui.sampled, id => ({ cls: id === ui.seed ? "on" : "", onclick: act(async () => {
        ui.seed = id;   // seed_image_1
        ui.related = (await api("POST", "/api/p3/match", { seed_image: id, k: +k.value })).related_images;
        renderView();
      }) }))));
  if (!ui.seed) return;
  const name = h("input", { type: "text", placeholder: "class name" });
  v.append(h("div", { class: "card" }, h("h3", {}, `Related images (${ui.related.length})`),
    gallery(ui.related.map(r => r.id), id => ({ badge: ui.related.find(r => r.id === id).similarity.toFixed(2), cls: id === ui.seed ? "on" : "" })),
    h("div", { class: "row", style: "margin-top:12px" }, name,
      h("button", { onclick: act(async () => {
        await api("POST", "/api/assign", { class_name: name.value, image_ids: ui.related.map(r => r.id), via: "seed" });
        ui.seed = null; ui.related = []; await reload();
      }) }, "Assign class name"))));
}

// ------------------------------------------------------------------ process 4
function viewPhrases(v) {
  v.append(h("h2", {}, "4 · Feature phrases"),
    h("p", { class: "lead" }, "A prompt is composed from the class name, model_3 generates descriptive phrases, which are split into a list. Select the phrases that describe the class well."));
  if (needClass(v)) return;
  const c = active();
  v.append(h("div", { class: "card" }, h("h3", {}, `Class: ${c.class_name}`),
    h("div", { class: "row" }, h("button", { onclick: act(async () => {
      await runJob("/api/p4/generate", { class_name: c.class_name }, "model_3 generating phrases"); reload();
    }) }, c.raw_phrases ? "Regenerate phrases" : "Generate phrases"),
    h("span", { class: "muted" }, `${c.selected_phrases.length} of ${c.feature_phrases.length} selected`)),
    c.phrase_prompt ? h("details", {}, h("summary", {}, "phrase prompt & raw model output"), h("pre", {}, c.phrase_prompt), h("pre", {}, c.raw_phrases)) : null));
  if (!c.feature_phrases.length) return;
  const selected = new Set(c.selected_phrases);
  const save = act(async () => { await api("PUT", "/api/p4/selected", { class_name: c.class_name, selected_phrases: [...selected] }); reload(); });
  v.append(h("div", { class: "card phrases" }, h("h3", {}, "Feature phrases"),
    h("div", { class: "row", style: "margin-bottom:6px" },
      h("button", { class: "ghost", onclick: () => { c.feature_phrases.forEach(p => selected.add(p)); save(); } }, "Select all"),
      h("button", { class: "ghost", onclick: () => { selected.clear(); save(); } }, "Clear")),
    c.feature_phrases.map(p => h("label", {}, h("input", { type: "checkbox", checked: selected.has(p), onchange: e => { e.target.checked ? selected.add(p) : selected.delete(p); save(); } }), p))));
  if (c.phrase_rounds.length) v.append(h("div", { class: "card" }, h("h3", {}, "Earlier generations"),
    c.phrase_rounds.map((r, i) => h("details", {}, h("summary", {}, `round ${i + 1}`), h("pre", {}, r.feature_phrases.join("\n"))))));
}

// ------------------------------------------------------------------ process 5
function histogram(scores, ranges) {
  const Wd = 560, Ht = 180, m = 28, bins = 20;
  const counts = Array(bins).fill(0);
  for (const v of Object.values(scores)) counts[Math.min(bins - 1, Math.floor(v * bins))]++;
  const max = Math.max(1, ...counts);
  const x = v => m + v * (Wd - 2 * m), y = c => Ht - m - c / max * (Ht - 2 * m);
  const svg = s("svg", { width: Wd, height: Ht });
  for (const [key, col] of [["hard", "#d9822b"], ["simple", "#2e9e5b"]]) {
    const [lo, hi] = ranges[key];
    svg.append(s("rect", { x: x(lo), y: m - 10, width: Math.max(1, x(hi) - x(lo)), height: Ht - 2 * m + 10, fill: col, opacity: 0.13 }));
  }
  counts.forEach((c, i) => svg.append(s("rect", { x: x(i / bins) + 1, y: y(c), width: (Wd - 2 * m) / bins - 2, height: Ht - m - y(c), fill: "#55606e" },
    s("title", {}, `${(i / bins).toFixed(2)}–${((i + 1) / bins).toFixed(2)}: ${c}`))));
  svg.append(s("line", { x1: m, x2: Wd - m, y1: Ht - m, y2: Ht - m, stroke: "#999" }));
  for (let t = 0; t <= 1.0001; t += 0.25) svg.append(s("text", { x: x(t), y: Ht - 10, "font-size": 11, "text-anchor": "middle", fill: "#6b7380" }, t.toFixed(2)));
  svg.append(s("text", { x: m, y: 14, "font-size": 11, fill: "#6b7380" }, `similarity to class (n=${Object.keys(scores).length})`));
  return svg;
}

function viewCurate(v) {
  v.append(h("h2", {}, "5 · Curate simple and hard examples"),
    h("p", { class: "lead" }, "model_2 scores every unknown object against the class name. Set a score range for simple (typical) and hard (atypical) candidates, then keep the good ones."));
  if (needClass(v)) return;
  const c = active();
  const scores = c.similarity_scores;
  const has = Object.keys(scores).length > 0;
  v.append(h("div", { class: "card" }, h("h3", {}, `Class: ${c.class_name}`),
    h("button", { onclick: act(async () => {
      await runJob("/api/p5/score", { class_name: c.class_name }, "model_2 scoring images");
      await api("POST", "/api/p5/filter", { class_name: c.class_name, filter_ranges: active()?.filter_ranges || c.filter_ranges }).catch(() => {});
      reload();
    }) }, has ? "Re-score images" : "Score unknown images")));
  if (!has) return;

  const fr = ui.histFilter && ui.histFilter.cls === c.class_name ? ui.histFilter.ranges : structuredClone(c.filter_ranges);
  ui.histFilter = { cls: c.class_name, ranges: fr };
  const histBox = h("div", {}, histogram(scores, fr));
  const num = (key, idx) => h("input", { type: "number", min: 0, max: 1, step: 0.05, value: fr[key][idx], style: "width:80px",
    oninput: e => { fr[key][idx] = Math.max(0, Math.min(1, +e.target.value)); histBox.replaceChildren(histogram(scores, fr)); } });
  v.append(h("div", { class: "card" }, h("h3", {}, "Similarity distribution & filter ranges"), histBox,
    h("div", { class: "ranges" },
      h("span", {}), h("span", { class: "muted" }, "from"), h("span", { class: "muted" }, "to"),
      h("span", {}, h("span", { class: "sw", style: "background:#2e9e5b" }), "simple"), num("simple", 0), num("simple", 1),
      h("span", {}, h("span", { class: "sw", style: "background:#d9822b" }), "hard"), num("hard", 0), num("hard", 1)),
    h("div", { class: "row", style: "margin-top:10px" }, h("button", { onclick: act(async () => {
      await api("POST", "/api/p5/filter", { class_name: c.class_name, filter_ranges: fr }); ui.histFilter = null; reload();
    }) }, "Apply ranges"), h("span", { class: "muted" }, "Applying resets the curated selections."))));

  const cs = new Set(c.curated_simple), ch = new Set(c.curated_hard);
  const save = act(async () => { await api("PUT", "/api/p5/curated", { class_name: c.class_name, curated_simple: [...cs], curated_hard: [...ch] }); reload(); });
  const toggle = (set, id) => () => { set.has(id) ? set.delete(id) : set.add(id); save(); };
  v.append(h("div", { class: "card" }, h("h3", {}, `Simple candidates — kept ${cs.size}/${c.simple_candidates.length} (click to toggle)`),
    gallery(c.simple_candidates, id => ({ cls: `simple ${cs.has(id) ? "on" : "off"}`, badge: scores[id].toFixed(2), onclick: toggle(cs, id) }))));
  v.append(h("div", { class: "card" }, h("h3", {}, `Hard candidates — picked ${ch.size}/${c.hard_candidates.length} (click to pick)`),
    gallery(c.hard_candidates, id => ({ cls: `hard ${ch.has(id) ? "on" : ""}`, badge: scores[id].toFixed(2), onclick: toggle(ch, id) }))));
}

// ------------------------------------------------------------------ process 6
function attrBars(names, a, b, labels) {
  // show the attributes with the biggest values in either vector
  const idx = names.map((_, i) => i).sort((i, j) => Math.max(b?.[j] ?? 0, a[j]) - Math.max(b?.[i] ?? 0, a[i])).slice(0, 12);
  const Wd = 520, row = 20, lab = 170;
  const svg = s("svg", { width: Wd, height: idx.length * row + 24 });
  const mx = Math.max(1e-6, ...idx.map(i => Math.max(Math.abs(a[i]), Math.abs(b?.[i] ?? 0))));
  idx.forEach((i, r) => {
    const y = 20 + r * row;
    svg.append(s("text", { x: lab - 6, y: y + 12, "font-size": 12, "text-anchor": "end", fill: "#1d232b" }, names[i]));
    svg.append(s("rect", { x: lab, y: y + 1, width: Math.max(0, a[i]) / mx * (Wd - lab - 10), height: 7, fill: "#9aa4b1" }));
    if (b) svg.append(s("rect", { x: lab, y: y + 9, width: Math.max(0, b[i]) / mx * (Wd - lab - 10), height: 7, fill: "#2f6fde" }));
  });
  svg.append(s("rect", { x: lab, y: 4, width: 10, height: 8, fill: "#9aa4b1" }), s("text", { x: lab + 14, y: 12, "font-size": 11 }, labels[0]));
  if (b) svg.append(s("rect", { x: lab + 150, y: 4, width: 10, height: 8, fill: "#2f6fde" }), s("text", { x: lab + 164, y: 12, "font-size": 11 }, labels[1]));
  return svg;
}

function lossCurve(log) {
  const Wd = 300, Ht = 140, m = 24;
  const xs = log.map(l => l.step), ys = log.map(l => l.loss);
  const x = v => m + (v - xs[0]) / Math.max(1, xs.at(-1) - xs[0]) * (Wd - 2 * m);
  const ymax = Math.max(...ys), ymin = Math.min(...ys);
  const y = v => Ht - m - (v - ymin) / Math.max(1e-9, ymax - ymin) * (Ht - 2 * m);
  return s("svg", { width: Wd, height: Ht },
    s("polyline", { points: log.map(l => `${x(l.step)},${y(l.loss)}`).join(" "), fill: "none", stroke: "#2f6fde", "stroke-width": 2 }),
    s("text", { x: m, y: 14, "font-size": 11, fill: "#6b7380" }, `loss ${ys[0].toFixed(3)} → ${ys.at(-1).toFixed(3)}`),
    s("text", { x: Wd - m, y: Ht - 6, "font-size": 11, fill: "#6b7380", "text-anchor": "end" }, `step ${xs.at(-1)}`));
}

function viewTrain(v) {
  v.append(h("h2", {}, "6 · Tune text and visual prompts"),
    h("p", { class: "lead" }, "model_2 embeds the selected phrases; tool_3 averages them into an initial text prompt, expands the curated simple examples with augmentations, and trains text + visual prompts with the hard examples weighted higher."));
  if (needClass(v)) return;
  const c = active();
  const ready = c.selected_phrases.length && c.curated_simple.length;
  v.append(h("div", { class: "card" }, h("h3", {}, `Inputs for ${c.class_name}`),
    h("table", {}, h("tbody", {},
      h("tr", {}, h("th", {}, "selected phrases"), h("td", {}, c.selected_phrases.join(" · ") || "— (step 4)")),
      h("tr", {}, h("th", {}, "curated simple"), h("td", {}, String(c.curated_simple.length))),
      h("tr", {}, h("th", {}, "curated hard"), h("td", {}, String(c.curated_hard.length))))),
    h("div", { class: "row", style: "margin-top:10px" }, h("button", { disabled: !ready, onclick: act(async () => {
      await runJob("/api/p6/train", { class_name: c.class_name }, "Training prompts"); reload();
    }) }, c.tuned_text_prompts ? "Re-train" : "Train prompts"),
    ready ? null : h("span", { class: "muted" }, "Needs selected phrases (step 4) and curated simple examples (step 5)."))));
  if (!c.tuned_text_prompts) return;
  const names = ui.state.attributes;
  v.append(h("div", { class: "two" },
    h("div", { class: "card" }, h("h3", {}, "Text prompt: initial vs tuned (top attributes)"),
      attrBars(names, c.text_prompt_init, c.tuned_text_prompts.vector, ["initial (mean of phrases)", "tuned"])),
    h("div", { class: "card" }, h("h3", {}, "Training"), lossCurve(c.training_log),
      h("p", { class: "muted" }, `${c.training_crops.length} training crops (${c.curated_simple.length} originals + augmentations), ${c.curated_hard.length} hard, ${c.n_negatives ?? "?"} negatives`),
      h("p", { class: "muted" }, `weights: text ${c.tuned_text_prompts.weight.toFixed(2)}, visual ${c.tuned_visual_prompts.weight.toFixed(2)}`))));
  v.append(h("div", { class: "card" }, h("h3", {}, "Training crops (expanded)"),
    h("div", { class: "gallery" }, c.training_crops.map((t, i) => h("div", { class: "tile", title: t.aug },
      h("img", { src: "/data/" + t.file }), h("span", { class: "badge" }, c.training_targets[i].toFixed(1)), h("span", { class: "badge left" }, t.aug))))));
}

// ------------------------------------------------------------------ process 7
function metricBars(metrics) {
  const variants = [...new Set(metrics.map(m => m.variant))];
  const names = [...new Set(metrics.map(m => m.metric))];
  const cols = ["#9aa4b1", "#2f6fde", "#d9822b", "#2e9e5b"];
  const Wd = 640, Ht = 240, m = 34, gw = (Wd - 2 * m) / names.length, bw = (gw - 24) / variants.length;
  const y = v => Ht - m - v * (Ht - 2 * m);
  const svg = s("svg", { width: Wd, height: Ht + 24 });
  for (const t of [0, 0.5, 1]) svg.append(s("line", { x1: m, x2: Wd - m, y1: y(t), y2: y(t), stroke: "#e3e6ea" }), s("text", { x: m - 6, y: y(t) + 4, "font-size": 11, "text-anchor": "end", fill: "#6b7380" }, t));
  names.forEach((n, gi) => {
    variants.forEach((vn, vi) => {
      const mm = metrics.find(q => q.metric === n && q.variant === vn); const val = Number.isFinite(mm?.value) ? mm.value : 0;
      const x = m + gi * gw + 12 + vi * bw;
      svg.append(s("rect", { x, y: y(val), width: bw - 3, height: Ht - m - y(val), fill: cols[vi % cols.length] }, s("title", {}, `${vn} ${n}: ${val.toFixed(3)}`)));
      svg.append(s("text", { x: x + (bw - 3) / 2, y: y(val) - 3, "font-size": 10, "text-anchor": "middle", fill: "#1d232b" }, val.toFixed(2)));
    });
    svg.append(s("text", { x: m + gi * gw + gw / 2, y: Ht - m + 16, "font-size": 12, "text-anchor": "middle" }, n));
  });
  variants.forEach((vn, vi) => svg.append(s("rect", { x: m + vi * 150, y: Ht + 6, width: 10, height: 10, fill: cols[vi % cols.length] }), s("text", { x: m + vi * 150 + 14, y: Ht + 15, "font-size": 11 }, vn)));
  return svg;
}

function viewEvaluate(v) {
  v.append(h("h2", {}, "7 · Evaluate tuned prompts"),
    h("p", { class: "lead" }, "tool_3 scores the unknown objects with the initial and tuned prompts and compares them against your labels (assigned/curated images as positives, other classes and low-similarity images as negatives)."));
  if (needClass(v)) return;
  const c = active();
  v.append(h("div", { class: "card" }, h("button", { disabled: !c.tuned_text_prompts, onclick: act(async () => {
    await api("POST", "/api/p7/evaluate", { class_name: c.class_name }); reload();
  }) }, c.performance_metrics.length ? "Re-evaluate" : "Evaluate"), c.tuned_text_prompts ? null : h("span", { class: "muted" }, " Train prompts first (step 6).")));
  if (!c.performance_metrics.length) return;
  for (const split of [...new Set(c.performance_metrics.map(m => m.split))]) {
    const ms = c.performance_metrics.filter(m => m.split === split);
    v.append(h("div", { class: "card" }, h("h3", {}, `${split} — ${ms[0].n_pos} positives, ${ms[0].n_neg} negatives`), metricBars(ms)));
  }
  if (c.ranking) v.append(h("div", { class: "card" }, h("h3", {}, "Top-ranked unknown objects with the tuned prompts"),
    gallery(c.ranking.slice(0, 24).map(r => r.id), id => ({ badge: c.ranking.find(r => r.id === id).score.toFixed(2) }))));
}

reload().catch(e => toast(e.message));
