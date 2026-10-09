// System X frontend. State names follow the design identifiers (without version suffix).
"use strict";

const state = {
  dataset: null,            // dataset_1 (payload: columns, types, preview)
  causalSettings: null,     // causal_settings_1
  causalGraph: null,        // causal_graph_1 (PC output, CPDAG)
  causalModel: null,        // causal_model_1 (current committed version)
  history: [],              // all committed causal_model versions (loop keeps earlier rounds)
  pending: null,            // causal_model_2 + bic_change_1 awaiting keep/undo
  refinedCausalModel: null, // refined_causal_model_1
  mode: "refine",
  armed: null,              // first node clicked when adding an edge (refine)
  selectedEdge: null,       // edge selected in refine / debias
  focus: null,              // focus_1
  endpoints: { source: null, target: null }, // endpoints_1
  causalPaths: [],          // causal_paths_1*
  activePath: -1,
  evaluationSettings: null, // evaluation_settings_1
  originalMetrics: null,    // original_metrics_1
  debiasedCausalModel: null,// debiased_causal_model (refined edges with multiplier 0..1)
  debiasedReady: false,     // debiased_dataset_1 exists for the current debiased model
  debiasedPreview: null,
  evaluateChoice: "debiased_label", // evaluate_choice_1
  rounds: [],               // [{multipliers, metrics (debiased_metrics_1), choice}]
  activeRound: -1,
  downloadChoice: "csv",    // download_choice_1
  tableChoice: "original",
  positions: {},
  bicOriented: new Set(),
};

const $ = (id) => document.getElementById(id);
const NS = "http://www.w3.org/2000/svg";
const key = (e) => `${e.source}|${e.target}`;
const fmt = (v, d = 3) => (v === null || v === undefined || Number.isNaN(v) ? "–" : Number(v).toFixed(d));

function el(tag, attrs = {}, parent, text) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (text !== undefined) n.textContent = text;
  if (parent) parent.appendChild(n);
  return n;
}

function h(tag, attrs = {}, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (k === "class") n.className = v;
    else if (v === true) n.setAttribute(k, "");
    else if (v !== false && v !== null && v !== undefined) n.setAttribute(k, v);
  }
  for (const c of children) n.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return n;
}

function setStatus(msg, error = false) {
  const s = $("status");
  s.textContent = msg || "";
  s.classList.toggle("error", error);
}

async function api(path, body, label = "Working…") {
  setStatus(label);
  try {
    const res = await fetch(path, {
      method: body === undefined ? "GET" : "POST",
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(typeof data.detail === "string" ? data.detail : JSON.stringify(data.detail));
    setStatus("");
    return data;
  } catch (err) {
    setStatus(err.message, true);
    throw err;
  }
}

/* ------------------------------------------------------------------ dataset_1 */

$("file").addEventListener("change", async (ev) => {
  const f = ev.target.files[0];
  if (!f) return;
  const text = await f.text();
  loadDataset(await api("/api/dataset", { name: f.name, text }, "Loading dataset…"));
  ev.target.value = "";
});
$("use-sample").addEventListener("click", async () => loadDataset(await api("/api/dataset/sample", {}, "Loading sample…")));

function loadDataset(ds) {
  Object.assign(state, {
    dataset: ds, causalGraph: null, causalModel: null, history: [], pending: null, refinedCausalModel: null,
    focus: null, endpoints: { source: null, target: null }, causalPaths: [], evaluationSettings: null,
    originalMetrics: null, debiasedCausalModel: null, debiasedReady: false, debiasedPreview: null, rounds: [],
    activeRound: -1, armed: null, selectedEdge: null, tableChoice: "original",
  });
  $("dataset-info").textContent = `${ds.name}: ${ds.rows} rows × ${ds.columns.length} columns`;
  renderVarRows();
  renderEvalForm();
  $("causal-settings-panel").hidden = false;
  $("eval-settings-panel").hidden = false;
  setMode("refine");
  renderAll();
}

/* ------------------------------------------------------------------ process 1: causal settings → discovery */

function renderVarRows() {
  const tb = $("var-rows");
  tb.innerHTML = "";
  for (const c of state.dataset.columns) {
    const t = state.dataset.types[c];
    tb.append(h("tr", {},
      h("td", {}, h("input", { type: "checkbox", class: "use", "data-col": c, checked: true })),
      h("td", {}, c),
      h("td", {}, (() => {
        const s = h("select", { class: "type", "data-col": c },
          h("option", { value: "numeric", selected: t === "numeric" }, "numeric"),
          h("option", { value: "categorical", selected: t === "categorical" }, "categorical"));
        return s;
      })()),
      h("td", {}, h("input", { type: "checkbox", class: "root", "data-col": c })),
    ));
  }
}

$("causal-settings").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const q = (sel) => [...document.querySelectorAll(sel)];
  const settings = {
    variables: q("#var-rows input.use").filter((i) => i.checked).map((i) => i.dataset.col),
    types: Object.fromEntries(q("#var-rows select.type").map((s) => [s.dataset.col, s.value])),
    roots: q("#var-rows input.root").filter((i) => i.checked).map((i) => i.dataset.col),
    alpha: parseFloat($("alpha").value),
    max_cond: parseInt($("max-cond").value, 10),
  };
  if (settings.variables.length < 2) return setStatus("Choose at least two variables.", true);
  state.causalSettings = settings;
  const res = await api("/api/causal/discover", settings, "Discovering causal structure (PC) and fitting model…");
  state.causalGraph = res.causal_graph;
  state.bicOriented = new Set(res.causal_graph.edges.filter((e) => !e.directed)
    .flatMap((e) => [key(e), `${e.target}|${e.source}`]));
  state.causalModel = res.causal_model;
  state.history = [{ model: res.causal_model, note: "Discovered by PC + fitted", bic: res.causal_model.bic }];
  state.pending = null;
  state.refinedCausalModel = null;
  state.dataset = res.dataset;
  state.positions = layout(res.causal_model.nodes, res.causal_model.edges);
  resetDownstream();
  renderEvalForm(true);
  setMode("refine");
  const nu = res.causal_graph.edges.filter((e) => !e.directed).length;
  setStatus(`Found ${res.causal_graph.edges.length} edges; ${nu} undirected edge(s) oriented by BIC.`);
});

function resetDownstream() {
  Object.assign(state, {
    focus: null, endpoints: { source: null, target: null }, causalPaths: [], activePath: -1,
    debiasedCausalModel: null, debiasedReady: false, debiasedPreview: null, rounds: [], activeRound: -1,
    armed: null, selectedEdge: null, tableChoice: "original",
  });
}

/* ------------------------------------------------------------------ graph layout and drawing */

function layout(nodes, edges) {
  const parents = Object.fromEntries(nodes.map((n) => [n, []]));
  edges.forEach((e) => parents[e.target].push(e.source));
  const depth = {};
  const d = (n, seen = new Set()) => {
    if (depth[n] !== undefined) return depth[n];
    if (seen.has(n)) return 0;
    seen.add(n);
    depth[n] = parents[n].length ? 1 + Math.max(...parents[n].map((p) => d(p, seen))) : 0;
    return depth[n];
  };
  nodes.forEach((n) => d(n));
  const layers = [];
  nodes.forEach((n) => (layers[depth[n]] = layers[depth[n]] || []).push(n));
  const order = {};
  layers.forEach((L) => L.forEach((n, i) => (order[n] = i)));
  for (let pass = 0; pass < 4; pass++) {
    layers.forEach((L, li) => {
      if (li === 0) return;
      const bc = (n) => (parents[n].length ? parents[n].reduce((s, p) => s + order[p] / layers[depth[p]].length, 0) / parents[n].length : 0.5);
      L.sort((a, b) => bc(a) - bc(b));
      L.forEach((n, i) => (order[n] = i));
    });
  }
  const pos = {};
  layers.forEach((L, li) => L.forEach((n, i) => {
    pos[n] = { x: (li + 0.5) / layers.length, y: (i + 0.5) / L.length + (li % 2 ? 0.04 : -0.04) / L.length, layer: li };
  }));
  return pos;
}

// What the graph shows in each mode.
function graphView() {
  if (state.mode === "refine") {
    const base = state.causalModel;
    if (!base) return null;
    const shown = state.pending ? state.pending.model : base;
    const baseKeys = new Set(base.edges.map(key));
    const shownKeys = new Set(shown.edges.map(key));
    const edges = shown.edges.map((e) => ({ ...e, cls: baseKeys.has(key(e)) ? "" : "added" }));
    if (state.pending) base.edges.filter((e) => !shownKeys.has(key(e))).forEach((e) => edges.push({ ...e, cls: "removed" }));
    return { nodes: shown.nodes, edges };
  }
  const m = state.refinedCausalModel;
  if (!m) return null;
  if (state.mode === "debias" && state.debiasedCausalModel) {
    const mult = Object.fromEntries(state.debiasedCausalModel.edges.map((e) => [key(e), e.multiplier]));
    return { nodes: m.nodes, edges: m.edges.map((e) => ({ ...e, multiplier: mult[key(e)], cls: mult[key(e)] === 0 ? "removed" : "" })) };
  }
  return { nodes: m.nodes, edges: m.edges.map((e) => ({ ...e, cls: "" })) };
}

function nodeBox(n) {
  return { w: Math.max(54, n.length * 7 + 18), h: 26 };
}

function clip(from, to, box) {
  const dx = to.x - from.x, dy = to.y - from.y;
  if (!dx && !dy) return { ...from };
  const sx = dx ? box.w / 2 / Math.abs(dx) : Infinity;
  const sy = dy ? box.h / 2 / Math.abs(dy) : Infinity;
  const s = Math.min(sx, sy);
  return { x: from.x + dx * s, y: from.y + dy * s };
}

function drawGraph() {
  const svg = $("graph");
  svg.innerHTML = "";
  const view = graphView();
  $("graph-empty").hidden = !!view;
  if (!view) return;
  const W = svg.clientWidth || 600, H = svg.clientHeight || 460;
  const P = (n) => ({ x: 50 + state.positions[n].x * (W - 100), y: 30 + state.positions[n].y * (H - 60) });

  const defs = el("defs", {}, svg);
  for (const [id, color] of [["pos", "var(--pos)"], ["neg", "var(--neg)"], ["off", "#aaa"]]) {
    const m = el("marker", { id: `arrow-${id}`, viewBox: "0 0 10 10", refX: 9, refY: 5, markerWidth: 9, markerHeight: 9, markerUnits: "userSpaceOnUse", orient: "auto" }, defs);
    el("path", { d: "M0,0 L10,5 L0,10 z", fill: color }, m);
  }

  // path highlighting (process 4)
  let pathEdges = null, pathNodes = null;
  if (state.mode === "paths" && state.causalPaths.length) {
    const list = state.activePath >= 0 ? [state.causalPaths[state.activePath]] : state.causalPaths;
    pathEdges = new Set(); pathNodes = new Set();
    list.forEach((p) => p.forEach((n, i) => { pathNodes.add(n); if (i) pathEdges.add(`${p[i - 1]}|${n}`); }));
  }

  const gE = el("g", {}, svg);
  for (const e of view.edges) {
    const a = P(e.source), b = P(e.target);
    // Edges that skip a layer bend sideways so they do not run behind intermediate nodes.
    const span = Math.abs(state.positions[e.target].layer - state.positions[e.source].layer);
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const bend = span > 1 || (span === 0 && len > 120) ? 65 * Math.max(1, span - 1) : 0;
    const c = { x: (a.x + b.x) / 2 - ((b.y - a.y) / len) * bend, y: (a.y + b.y) / 2 + ((b.x - a.x) / len) * bend };
    const s = clip(a, c, nodeBox(e.source)), t = clip(b, c, nodeBox(e.target));
    const mult = e.multiplier ?? 1;
    const sign = e.weight >= 0 ? "pos" : "neg";
    const width = 1.2 + 6 * Math.min(1, Math.abs(e.std_weight ?? 0)) * Math.max(mult, 0.15);
    const cls = ["edge", e.cls];
    if (state.selectedEdge && key(state.selectedEdge) === key(e)) cls.push("selected");
    if (pathEdges) cls.push(pathEdges.has(key(e)) ? "path-hl" : "dim");
    if (state.focus?.kind === "edge" && key(state.focus) === key(e) && state.mode === "explore") cls.push("selected");
    const g = el("g", { class: cls.join(" ") }, gE);
    const d = bend ? `M${s.x},${s.y} Q${c.x},${c.y} ${t.x},${t.y}` : `M${s.x},${s.y} L${t.x},${t.y}`;
    el("path", {
      class: "line", d, stroke: e.cls === "removed" ? "#aaa" : `var(--${sign})`, "stroke-width": width,
      "marker-end": `url(#arrow-${e.cls === "removed" ? "off" : sign})`,
      "stroke-dasharray": state.bicOriented.has(key(e)) && e.cls !== "removed" ? "6 3" : "none",
    }, g);
    const hit = el("path", { class: "hit", d }, g);
    el("title", {}, hit, `${e.source} → ${e.target}\nweight ${fmt(e.weight)} (standardized ${fmt(e.std_weight)})` +
      (mult !== 1 ? `\nkept ${Math.round(mult * 100)}%` : ""));
    hit.addEventListener("click", (ev) => { ev.stopPropagation(); onEdgeClick(e); });
    const label = mult !== 1 ? `${fmt(e.std_weight, 2)} ×${Math.round(mult * 100)}%` : fmt(e.std_weight, 2);
    const mid = bend ? { x: (s.x + 2 * c.x + t.x) / 4, y: (s.y + 2 * c.y + t.y) / 4 } : { x: (s.x + t.x) / 2, y: (s.y + t.y) / 2 };
    el("text", { x: mid.x + 6, y: mid.y - 6 }, g, e.cls === "removed" ? "removed" : label);
  }

  const roots = new Set(state.causalSettings?.roots || []);
  const gN = el("g", {}, svg);
  for (const n of view.nodes) {
    const p = P(n), box = nodeBox(n);
    const cls = ["node"];
    if (roots.has(n)) cls.push("root");
    if (state.armed === n) cls.push("armed");
    if (state.mode === "explore" && state.focus?.kind === "node" && state.focus.node === n) cls.push("focus");
    if (state.mode === "paths" && (state.endpoints.source === n || state.endpoints.target === n)) cls.push("endpoint");
    if (pathNodes && !pathNodes.has(n)) cls.push("dim");
    const g = el("g", { class: cls.join(" "), transform: `translate(${p.x},${p.y})` }, gN);
    const r = el("rect", { x: -box.w / 2, y: -box.h / 2, width: box.w, height: box.h, rx: 13 }, g);
    r.setAttribute("style", "fill:#fff;stroke:#4a5266;stroke-width:1.5;cursor:pointer");
    if (cls.includes("armed")) r.setAttribute("style", "fill:#eef3ff;stroke:var(--accent);stroke-width:3;cursor:pointer");
    if (cls.includes("focus") || cls.includes("endpoint")) r.setAttribute("style", "fill:#fff6d6;stroke:var(--sel);stroke-width:3;cursor:pointer");
    if (roots.has(n)) r.style.strokeDasharray = "4 2";
    el("text", { "text-anchor": "middle", dy: "0.35em" }, g, n);
    if (state.mode === "paths" && state.endpoints.source === n) el("text", { "text-anchor": "middle", y: -18, class: "muted" }, g, "from");
    if (state.mode === "paths" && state.endpoints.target === n) el("text", { "text-anchor": "middle", y: -18 }, g, "to");
    r.addEventListener("click", (ev) => { ev.stopPropagation(); onNodeClick(n); });
  }
  svg.onclick = () => { state.armed = null; state.selectedEdge = null; renderAll(); };
}

window.addEventListener("resize", () => drawGraph());

/* ------------------------------------------------------------------ modes */

document.querySelectorAll("#modes button").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));

function setMode(mode) {
  state.mode = mode;
  state.armed = null;
  state.selectedEdge = null;
  if (mode === "debias" && !state.debiasedCausalModel && state.refinedCausalModel) resetDebiasedModel();
  renderAll();
}

const HINTS = {
  refine: "Click node → node to add an edge · click an edge to delete or reverse it",
  explore: "Click a node or an edge to see its distribution",
  paths: "Click the source node, then the target node",
  debias: "Click an edge to weaken or remove it",
};

function onNodeClick(n) {
  if (state.mode === "refine") {
    if (state.pending) return setStatus("Keep or undo the pending change first.", true);
    state.selectedEdge = null;
    if (!state.armed) state.armed = n;
    else if (state.armed === n) state.armed = null;
    else { const a = state.armed; state.armed = null; proposeAdd(a, n); }
    renderAll();
  } else if (state.mode === "explore") {
    selectFocus({ kind: "node", node: n });
  } else if (state.mode === "paths") {
    const ep = state.endpoints;
    if (!ep.source || ep.target) state.endpoints = { source: n, target: null };
    else if (ep.source !== n) state.endpoints = { source: ep.source, target: n };
    syncPathSelects();
    extractPaths();
  }
}

function onEdgeClick(e) {
  if (state.mode === "refine") {
    if (state.pending) return setStatus("Keep or undo the pending change first.", true);
    if (e.cls === "removed") return;
    state.armed = null;
    state.selectedEdge = { source: e.source, target: e.target };
  } else if (state.mode === "explore") {
    return selectFocus({ kind: "edge", source: e.source, target: e.target });
  } else if (state.mode === "debias") {
    state.selectedEdge = { source: e.source, target: e.target };
  }
  renderAll();
}

/* ------------------------------------------------------------------ process 2: refine (human modify → tool_3 evaluate → keep/undo → confirm) */

const plain = (edges) => edges.map((e) => ({ source: e.source, target: e.target }));

async function proposeChange(newEdges, note) {
  const res = await api("/api/model/score", {
    nodes: state.causalModel.nodes, previous_edges: plain(state.causalModel.edges), edges: plain(newEdges),
  }, "Scoring change (BIC)…");
  state.pending = { model: res.model, bicChange: res.bic_change, note };
  state.selectedEdge = null;
  renderAll();
}

function proposeAdd(a, b) {
  const edges = state.causalModel.edges;
  if (edges.some((e) => e.source === a && e.target === b)) return setStatus(`${a} → ${b} already exists.`, true);
  if (edges.some((e) => e.source === b && e.target === a)) {
    return proposeChange(edges.map((e) => (e.source === b && e.target === a ? { source: a, target: b } : e)), `Reverse ${b} → ${a}`);
  }
  proposeChange([...edges, { source: a, target: b }], `Add ${a} → ${b}`);
}

$("edge-delete").addEventListener("click", () => {
  const s = state.selectedEdge;
  proposeChange(state.causalModel.edges.filter((e) => key(e) !== key(s)), `Delete ${s.source} → ${s.target}`);
});
$("edge-reverse").addEventListener("click", () => {
  const s = state.selectedEdge;
  proposeChange(state.causalModel.edges.map((e) => (key(e) === key(s) ? { source: s.target, target: s.source } : e)),
    `Reverse ${s.source} → ${s.target}`);
});
$("keep").addEventListener("click", () => {
  state.causalModel = state.pending.model;
  state.history.push({ model: state.pending.model, note: state.pending.note, bic: state.pending.model.bic });
  state.pending = null;
  renderAll();
});
$("undo").addEventListener("click", () => { state.pending = null; renderAll(); });
$("confirm-model").addEventListener("click", () => {
  state.refinedCausalModel = structuredClone(state.causalModel);
  state.refinedVersion = state.history.findIndex((v) => v.model === state.causalModel) + 1;
  resetDownstream();
  setStatus("Refined causal model confirmed. Explore, trace paths, or debias.");
  renderAll();
});

function renderRefinePanel() {
  const se = state.selectedEdge;
  $("edge-actions").hidden = !(se && state.mode === "refine" && !state.pending);
  if (se) $("edge-selected").textContent = `${se.source} → ${se.target}`;
  $("pending").hidden = !state.pending;
  if (state.pending) {
    const d = state.pending.bicChange;
    $("pending-text").textContent = state.pending.note;
    const b = $("bic-change");
    b.textContent = `BIC change ${d > 0 ? "+" : ""}${d.toFixed(1)} — ${d < 0 ? "better fit" : d > 0 ? "worse fit" : "no change"}`;
    b.className = "bic " + (d < 0 ? "better" : d > 0 ? "worse" : "");
  }
  const ol = $("history");
  ol.innerHTML = "";
  state.history.forEach((v, i) => {
    const current = v.model === state.causalModel;
    const li = h("li", { class: current ? "current" : "" },
      `${v.note} · BIC ${v.bic.toFixed(1)}`, current ? " (current)" : "");
    if (!current) li.append(h("button", {
      onclick: () => { if (state.pending) return setStatus("Keep or undo the pending change first.", true); proposeChange(v.model.edges, `Restore version ${i + 1}`); },
    }, "Restore"));
    ol.append(li);
  });
  $("confirm-model").disabled = !state.causalModel || !!state.pending;
  $("refined-info").textContent = state.refinedCausalModel
    ? `Refined model confirmed (${state.refinedCausalModel.edges.length} edges, BIC ${state.refinedCausalModel.bic.toFixed(1)}).`
    : "";
}

/* ------------------------------------------------------------------ process 3: focus → distribution view */

async function selectFocus(focus) {
  state.focus = focus;
  drawGraph();
  const data = await api("/api/distribution", focus, "Computing distribution…");
  drawDistribution($("distribution"), data);
}

const PALETTE = ["#2f6fd6", "#d9732b", "#18a07a", "#9b59b6", "#c43d3d", "#7f8c8d", "#e1b12c"];

function chartFrame(container, title, W = 310, H = 220) {
  container.innerHTML = "";
  const svg = el("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}` }, container);
  el("text", { x: 0, y: 12, class: "chart-title" }, svg, title);
  return { svg, W, H, m: { l: 40, r: 8, t: 22, b: 34 } };
}

function axes(f, xLabel, yMax) {
  const { svg, W, H, m } = f;
  el("line", { x1: m.l, x2: W - m.r, y1: H - m.b, y2: H - m.b, class: "axis" }, svg);
  el("line", { x1: m.l, x2: m.l, y1: m.t, y2: H - m.b, class: "axis" }, svg);
  el("text", { x: (W + m.l) / 2, y: H - 4, "text-anchor": "middle", "font-size": 11, fill: "#6b7385" }, svg, xLabel);
  if (yMax !== undefined) el("text", { x: m.l - 4, y: m.t + 8, "text-anchor": "end", "font-size": 10, fill: "#6b7385" }, svg, yMax);
}

function drawDistribution(container, d) {
  if (d.chart === "histogram" || d.chart === "bars") {
    const f = chartFrame(container, d.title);
    const { svg, W, H, m } = f;
    const n = d.counts.length, max = Math.max(...d.counts, 1);
    const bw = (W - m.l - m.r) / n;
    d.counts.forEach((c, i) => {
      const bh = (c / max) * (H - m.t - m.b);
      const r = el("rect", { x: m.l + i * bw + 1, y: H - m.b - bh, width: Math.max(bw - 2, 1), height: bh, fill: PALETTE[0] }, svg);
      const lab = d.chart === "bars" ? d.labels[i] : `${fmt(d.edges[i], 1)} – ${fmt(d.edges[i + 1], 1)}`;
      el("title", {}, r, `${lab}: ${c}`);
      if (d.chart === "bars") el("text", { x: m.l + i * bw + bw / 2, y: H - m.b + 12, "text-anchor": "middle", "font-size": 10 }, svg, lab.slice(0, 12));
    });
    axes(f, d.chart === "bars" ? "" : `${fmt(d.edges[0], 1)} … ${fmt(d.edges[n], 1)}`, max);
    if (d.stats) container.append(h("p", { class: "muted" }, `mean ${fmt(d.stats.mean, 2)} · sd ${fmt(d.stats.sd, 2)} · range ${fmt(d.stats.min, 1)}–${fmt(d.stats.max, 1)}`));
  } else if (d.chart === "scatter") {
    const f = chartFrame(container, d.title);
    const { svg, W, H, m } = f;
    const xs = d.points.map((p) => p[0]), ys = d.points.map((p) => p[1]);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const sx = (v) => m.l + ((v - x0) / (x1 - x0 || 1)) * (W - m.l - m.r);
    const sy = (v) => H - m.b - ((v - y0) / (y1 - y0 || 1)) * (H - m.t - m.b);
    d.points.forEach(([x, y]) => el("circle", { cx: sx(x), cy: sy(y), r: 2, fill: PALETTE[0], "fill-opacity": 0.4 }, svg));
    axes(f, `${d.x} (${fmt(x0, 1)}–${fmt(x1, 1)})`, fmt(y1, 1));
    el("text", { x: m.l + 4, y: m.t + 10, "font-size": 10, fill: "#6b7385" }, svg, d.y);
    container.append(h("p", { class: "muted" }, `correlation r = ${fmt(d.r, 2)} (sample of ${d.points.length})`));
  } else if (d.chart === "grouped_histogram") {
    const f = chartFrame(container, d.title);
    const { svg, W, H, m } = f;
    const n = d.edges.length - 1;
    const props = d.groups.map((g) => g.counts.map((c) => c / g.n));
    const max = Math.max(...props.flat(), 0.01);
    const bw = (W - m.l - m.r) / n;
    d.groups.forEach((g, gi) => {
      const pts = props[gi].map((p, i) => `${m.l + i * bw + bw / 2},${H - m.b - (p / max) * (H - m.t - m.b)}`);
      el("polyline", { points: pts.join(" "), fill: "none", stroke: PALETTE[gi % PALETTE.length], "stroke-width": 2 }, svg);
    });
    axes(f, `${d.variable} (${fmt(d.edges[0], 1)} … ${fmt(d.edges[n], 1)})`, `${Math.round(max * 100)}%`);
    container.append(h("div", { class: "metric-legend" }, ...d.groups.map((g, gi) =>
      h("span", {}, h("i", { style: `background:${PALETTE[gi % PALETTE.length]}` }), `${d.group_by}=${g.group} · mean ${fmt(g.mean, 2)} · n ${g.n}`))));
  } else if (d.chart === "stacked") {
    const f = chartFrame(container, d.title, 310, 40 + d.rows.length * 28);
    const { svg, W } = f;
    const left = 90, bw = W - left - 8;
    d.rows.forEach((row, ri) => {
      let x = left;
      el("text", { x: left - 4, y: 34 + ri * 28 + 12, "text-anchor": "end", "font-size": 10 }, svg, String(row).slice(0, 14));
      d.values[ri].forEach((v, ci) => {
        const r = el("rect", { x, y: 30 + ri * 28, width: v * bw, height: 20, fill: PALETTE[ci % PALETTE.length] }, svg);
        el("title", {}, r, `${d.row_var}=${row}, ${d.col_var}=${d.columns[ci]}: ${(v * 100).toFixed(1)}%`);
        if (v > 0.12) el("text", { x: x + 3, y: 30 + ri * 28 + 14, "font-size": 10, fill: "#fff" }, svg, `${Math.round(v * 100)}%`);
        x += v * bw;
      });
    });
    container.append(h("div", { class: "metric-legend" }, ...d.columns.map((c, ci) =>
      h("span", {}, h("i", { style: `background:${PALETTE[ci % PALETTE.length]}` }), `${d.col_var}=${c}`))));
  }
}

/* ------------------------------------------------------------------ process 4: endpoints → causal paths */

function syncPathSelects() {
  const nodes = state.refinedCausalModel?.nodes || [];
  for (const [id, k] of [["path-source", "source"], ["path-target", "target"]]) {
    const s = $(id);
    s.innerHTML = "";
    s.append(h("option", { value: "" }, "—"));
    nodes.forEach((n) => s.append(h("option", { value: n, selected: state.endpoints[k] === n }, n)));
  }
}
["path-source", "path-target"].forEach((id) => $(id).addEventListener("change", () => {
  state.endpoints = { source: $("path-source").value || null, target: $("path-target").value || null };
  extractPaths();
}));

async function extractPaths() {
  const { source, target } = state.endpoints;
  state.causalPaths = [];
  state.activePath = -1;
  if (source && target && source !== target) {
    const res = await api("/api/paths", { edges: plain(state.refinedCausalModel.edges), source, target }, "Extracting paths…");
    state.causalPaths = res.paths;
  }
  renderAll();
}

function renderPaths() {
  const ul = $("paths");
  ul.innerHTML = "";
  const { source, target } = state.endpoints;
  if (!source || !target) return;
  if (!state.causalPaths.length) return ul.append(h("li", { class: "muted" }, `No directed path from ${source} to ${target}.`));
  const w = Object.fromEntries(state.refinedCausalModel.edges.map((e) => [key(e), e.std_weight]));
  state.causalPaths.forEach((p, i) => {
    const effect = p.slice(1).reduce((acc, n, j) => acc * w[`${p[j]}|${n}`], 1);
    ul.append(h("li", {
      class: state.activePath === i ? "active" : "",
      onclick: () => { state.activePath = state.activePath === i ? -1 : i; renderAll(); },
    }, p.join(" → "), h("span", { class: "muted" }, `  · path effect ${fmt(effect, 3)}`)));
  });
}

/* ------------------------------------------------------------------ process 5: evaluation settings → metrics → dashboard */

function categoricalColumns() {
  return state.dataset.columns.filter((c) => state.dataset.types[c] === "categorical");
}

function fillSelect(id, values, preferred) {
  const s = $(id);
  const prev = s.value;
  s.innerHTML = "";
  values.forEach((v) => s.append(h("option", { value: v }, v)));
  if (values.includes(prev)) s.value = prev;
  else if (preferred !== undefined && values.includes(preferred)) s.value = preferred;
}

function renderEvalForm(keep = false) {
  const cats = categoricalColumns();
  if (!keep) { $("ev-label").value = ""; $("ev-sensitive").value = ""; }
  fillSelect("ev-label", cats, cats[cats.length - 1]);
  fillSelect("ev-sensitive", cats, cats[0]);
  updateCategoryOptions();
}
function updateCategoryOptions() {
  const cats = state.dataset.categories || {};
  const pos = cats[$("ev-label").value] || [];
  fillSelect("ev-positive", pos, pos.find((v) => /^(yes|1|true|1\.0|>50k)$/i.test(v)) ?? pos[pos.length - 1]);
  const grp = cats[$("ev-sensitive").value] || [];
  fillSelect("ev-privileged", grp, grp[grp.length - 1]);
}
$("ev-label").addEventListener("change", updateCategoryOptions);
$("ev-sensitive").addEventListener("change", updateCategoryOptions);

$("eval-settings").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const settings = {
    label: $("ev-label").value, positive: $("ev-positive").value,
    sensitive: $("ev-sensitive").value, privileged: $("ev-privileged").value,
    classifier: $("ev-classifier").value, test_size: parseFloat($("ev-test").value),
    drop_sensitive: $("ev-drop").checked, seed: 0,
  };
  if (!settings.label || !settings.sensitive) return setStatus("The dataset needs categorical label and sensitive columns.", true);
  if (settings.label === settings.sensitive) return setStatus("Label and sensitive attribute must differ.", true);
  const res = await api("/api/evaluate", { settings, target: "original" }, "Training classifier on original data…");
  state.evaluationSettings = settings;
  state.originalMetrics = res.metrics;
  state.rounds = [];          // metrics from earlier settings are not comparable
  state.activeRound = -1;
  renderAll();
});

const METRICS = [
  { k: "accuracy", label: "Accuracy", kind: "perf" },
  { k: "f1", label: "F1 score", kind: "perf" },
  { k: "statistical_parity_difference", label: "Statistical parity diff.", kind: "diff" },
  { k: "disparate_impact", label: "Disparate impact", kind: "ratio" },
  { k: "equal_opportunity_difference", label: "Equal opportunity diff.", kind: "diff" },
  { k: "average_odds_difference", label: "Average odds diff.", kind: "diff" },
];

// tool_7 translate: metrics record → dashboard (original_dashboard_1 / comparison_dashboard_1)
function drawDashboard() {
  const box = $("dashboard");
  const orig = state.originalMetrics;
  if (!orig) { box.className = "muted"; box.textContent = "Set the evaluation settings and evaluate the original dataset."; return; }
  box.className = "";
  box.innerHTML = "";
  const round = state.activeRound >= 0 ? state.rounds[state.activeRound] : null;
  const deb = round?.metrics;
  $("dashboard-title").textContent = deb ? `Comparison dashboard — original vs. round ${state.activeRound + 1}` : "Fairness dashboard — original dataset";
  const s = state.evaluationSettings;
  box.append(h("div", { class: "muted" }, `Label ${s.label}=${s.positive} · sensitive ${s.sensitive} (privileged ${s.privileged}) · ${s.classifier.replace("_", " ")}`));
  box.append(h("div", { class: "metric-legend" },
    h("span", {}, h("i", { style: "background:var(--orig)" }), "original"),
    deb ? h("span", {}, h("i", { style: "background:var(--deb)" }), `debiased (${round.choice === "original_label" ? "original labels" : "debiased labels"})`) : "",
    h("span", {}, h("i", { style: "background:#e8f6ef" }), "fair zone")));
  const W = 560, rowH = deb ? 40 : 30, left = 170, right = 110, bw = W - left - right;
  const svg = el("svg", { width: "100%", viewBox: `0 0 ${W} ${METRICS.length * rowH + 10}` }, box);
  METRICS.forEach((mt, i) => {
    const y = 5 + i * rowH;
    const [lo, hi, base, band] = mt.kind === "perf" ? [0, 1, 0, null] : mt.kind === "ratio" ? [0, 2, 1, [0.8, 1.25]] : [-0.5, 0.5, 0, [-0.1, 0.1]];
    const sx = (v) => left + ((Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo)) * bw;
    el("text", { x: left - 8, y: y + rowH / 2 + 4, "text-anchor": "end", "font-size": 12 }, svg, mt.label);
    if (band) el("rect", { x: sx(band[0]), y, width: sx(band[1]) - sx(band[0]), height: rowH - 6, fill: "#e8f6ef" }, svg);
    el("line", { x1: sx(base), x2: sx(base), y1: y - 2, y2: y + rowH - 4, stroke: "#9aa2b3" }, svg);
    const series = [["orig", orig[mt.k]], ...(deb ? [["deb", deb[mt.k]]] : [])];
    const bh = (rowH - 10) / series.length;
    series.forEach(([name, v], j) => {
      if (v === null || v === undefined) return;
      const x0 = sx(Math.min(base, v)), x1 = sx(Math.max(base, v));
      const r = el("rect", { x: x0, y: y + 2 + j * bh, width: Math.max(x1 - x0, 1), height: bh - 2, fill: `var(--${name})` }, svg);
      el("title", {}, r, `${mt.label} (${name === "orig" ? "original" : "debiased"}): ${fmt(v)}`);
    });
    const txt = deb ? `${fmt(orig[mt.k])} → ${fmt(deb[mt.k])}` : fmt(orig[mt.k]);
    el("text", { x: W - right + 8, y: y + rowH / 2 + 4, "font-size": 12 }, svg, txt);
  });
  const extra = [`Selection rate: privileged ${fmt(orig.selection_rate_privileged, 2)}, unprivileged ${fmt(orig.selection_rate_unprivileged, 2)}`];
  if (deb) extra.push(`→ debiased: ${fmt(deb.selection_rate_privileged, 2)} / ${fmt(deb.selection_rate_unprivileged, 2)} · data distortion ${fmt(deb.data_distortion, 4)}`);
  box.append(h("p", { class: "muted" }, extra.join(" ")));
}

/* ------------------------------------------------------------------ process 6: debias loop */

function resetDebiasedModel() {
  const m = state.refinedCausalModel;
  state.debiasedCausalModel = { nodes: m.nodes, edges: m.edges.map((e) => ({ source: e.source, target: e.target, multiplier: 1 })) };
  state.debiasedReady = false;
  if (state.tableChoice === "debiased") state.tableChoice = "original";
}
$("reset-debias").addEventListener("click", () => { resetDebiasedModel(); renderAll(); });

function setMultiplier(k, v) {
  const e = state.debiasedCausalModel.edges.find((x) => key(x) === k);
  e.multiplier = v;
  // [human modify] produces debiased_causal_model_2; the previous debiased_dataset no longer matches it.
  state.debiasedReady = false;
  if (state.tableChoice === "debiased") state.tableChoice = "original";
  renderAll();
}

function renderDebiasPanel() {
  const ul = $("debias-edges");
  ul.innerHTML = "";
  if (!state.debiasedCausalModel) return;
  const w = Object.fromEntries(state.refinedCausalModel.edges.map((e) => [key(e), e.std_weight]));
  const sens = state.evaluationSettings?.sensitive;
  const edges = [...state.debiasedCausalModel.edges].sort((a, b) =>
    (b.source === sens) - (a.source === sens) || Math.abs(w[key(b)]) - Math.abs(w[key(a)]));
  for (const e of edges) {
    const k = key(e);
    const sel = state.selectedEdge && key(state.selectedEdge) === k;
    const range = h("input", { type: "range", min: 0, max: 100, step: 5, value: Math.round(e.multiplier * 100) });
    range.addEventListener("change", () => setMultiplier(k, Number(range.value) / 100));
    const li = h("li", { class: [sel ? "selected" : "", e.multiplier === 0 ? "off" : ""].join(" "),
      title: `standardized weight ${fmt(w[k], 2)}` },
      h("span", {}, `${e.source} → ${e.target}`), range, h("span", {}, `${Math.round(e.multiplier * 100)}%`),
      h("button", { title: e.multiplier === 0 ? "Restore edge" : "Remove edge", onclick: () => setMultiplier(k, e.multiplier === 0 ? 1 : 0) }, e.multiplier === 0 ? "↺" : "×"));
    ul.append(li);
    if (sel) setTimeout(() => li.scrollIntoView({ block: "nearest" }), 0);
  }
  $("generate").disabled = !state.evaluationSettings;
  $("evaluate-box").hidden = !state.debiasedReady;
  $("download-box").hidden = !state.debiasedReady;
  const rr = $("debias-result");
  if (!state.evaluationSettings) rr.textContent = "Evaluate the original dataset first (left panel) to set the fairness evaluation settings.";
  else if (state.debiasedReady && state.debiasedPreview) {
    const ch = Object.entries(state.debiasedPreview.changed_cells).filter(([, n]) => n > 0)
      .map(([c, n]) => `${c} (${n})`).join(", ");
    rr.textContent = `Debiased dataset ready: ${state.debiasedPreview.rows} rows. Changed cells: ${ch || "none"}.`;
  } else rr.textContent = state.rounds.length ? "Edges changed — regenerate the debiased dataset." : "";

  const ol = $("rounds");
  ol.innerHTML = "";
  state.rounds.forEach((r, i) => {
    const changes = r.multipliers.filter((e) => e.multiplier !== 1)
      .map((e) => `${e.source}→${e.target} ${e.multiplier === 0 ? "removed" : Math.round(e.multiplier * 100) + "%"}`).join("; ") || "no edits";
    ol.append(h("li", { class: i === state.activeRound ? "current" : "" },
      `${changes} · SPD ${fmt(r.metrics.statistical_parity_difference, 3)} · acc ${fmt(r.metrics.accuracy, 3)}`,
      h("button", { onclick: () => { state.activeRound = i; renderAll(); } }, "Compare"),
      h("button", { onclick: () => {
        state.debiasedCausalModel = { nodes: state.refinedCausalModel.nodes, edges: structuredClone(r.multipliers) };
        state.debiasedReady = false; state.activeRound = i; renderAll();
      } }, "Restore edits")));
  });
}

$("generate").addEventListener("click", async () => {
  // [tool_5 execute] debiased_causal_model → debiased_dataset
  const res = await api("/api/debias", { refined: state.refinedCausalModel, debiased: state.debiasedCausalModel }, "Generating debiased dataset…");
  state.debiasedPreview = res;
  state.debiasedReady = true;
  state.tableChoice = "debiased";
  renderAll();
});

document.querySelectorAll("#evaluate-choice button").forEach((b) => b.addEventListener("click", () => {
  state.evaluateChoice = b.dataset.value; // evaluate_choice_1
  renderAll();
}));

$("evaluate-debiased").addEventListener("click", async () => {
  const res = await api("/api/evaluate", { settings: state.evaluationSettings, target: "debiased", evaluate_choice: state.evaluateChoice },
    "Training classifier on debiased data…");
  state.rounds.push({ multipliers: structuredClone(state.debiasedCausalModel.edges), metrics: res.metrics, choice: state.evaluateChoice });
  state.activeRound = state.rounds.length - 1;
  renderAll();
});

/* ------------------------------------------------------------------ process 7: download */

document.querySelectorAll("#download-choice button").forEach((b) => b.addEventListener("click", () => {
  state.downloadChoice = b.dataset.value; // download_choice_1
  renderAll();
}));
$("download").addEventListener("click", () => {
  window.location.href = `/api/download?format=${encodeURIComponent(state.downloadChoice)}`;
});

/* ------------------------------------------------------------------ data table */

document.querySelectorAll("#table-choice button").forEach((b) => b.addEventListener("click", () => {
  state.tableChoice = b.dataset.value;
  renderAll();
}));

function renderTable() {
  const box = $("table");
  box.innerHTML = "";
  if (!state.dataset) return;
  const cols = state.dataset.columns;
  const orig = state.dataset.preview;
  const showDeb = state.tableChoice === "debiased" && state.debiasedReady;
  const rows = showDeb ? state.debiasedPreview.preview : orig;
  const t = h("table", { class: "data" });
  t.append(h("thead", {}, h("tr", {}, h("th", {}, "#"), ...cols.map((c) => h("th", {}, `${c} `, h("span", { class: "muted" }, state.dataset.types[c][0]))))));
  const tb = h("tbody");
  rows.forEach((r, i) => {
    tb.append(h("tr", {}, h("td", { class: "muted" }, i + 1), ...cols.map((c) => {
      const changed = showDeb && String(r[c]) !== String(orig[i][c]);
      return changed ? h("td", { class: "changed" }, h("span", { class: "old" }, orig[i][c]), r[c]) : h("td", {}, r[c]);
    })));
  });
  t.append(tb);
  box.append(t);
  box.append(h("p", { class: "muted" }, `Showing first ${rows.length} of ${state.dataset.rows} rows${showDeb ? " — changed cells highlighted" : ""}.`));
}

/* ------------------------------------------------------------------ render */

function renderAll() {
  const refined = !!state.refinedCausalModel;
  document.querySelectorAll("#modes button").forEach((b) => {
    const m = b.dataset.mode;
    b.disabled = m !== "refine" && !refined;
    b.classList.toggle("active", m === state.mode);
  });
  document.querySelectorAll("#right [data-for]").forEach((p) => (p.hidden = p.dataset.for !== state.mode));
  $("graph-hint").textContent = state.causalModel ? HINTS[state.mode] : "";
  document.querySelectorAll("#evaluate-choice button").forEach((b) => b.classList.toggle("active", b.dataset.value === state.evaluateChoice));
  document.querySelectorAll("#download-choice button").forEach((b) => b.classList.toggle("active", b.dataset.value === state.downloadChoice));
  document.querySelectorAll("#table-choice button").forEach((b) => {
    b.classList.toggle("active", b.dataset.value === (state.debiasedReady ? state.tableChoice : "original"));
    if (b.dataset.value === "debiased") b.disabled = !state.debiasedReady;
  });
  if (state.mode === "explore" && !state.focus) $("distribution").innerHTML = "";
  if (state.mode === "paths") syncPathSelects();
  renderRefinePanel();
  renderPaths();
  renderDebiasPanel();
  drawDashboard();
  renderTable();
  drawGraph();
}

renderAll();
