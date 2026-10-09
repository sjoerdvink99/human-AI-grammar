// System X — frontend. State keys are named after the design's representations (r1..r20).
"use strict";

const S = {
  step: 1,
  r1: null,            // {table_id, columns, preview}            artifact tabular
  r2: null,            // discovery spec                          instruction record
  r3: null,            // CPDAG from tool_1                       artifact graph
  r4: [],              // versions [{graph, r5, note}]            artifact graph (r4_1, r4_2, …)
  cur: -1,             // index of the current r4 version
  r6: null,            // committed graph                         artifact graph
  r7: null, r8: null,  // selection record -> visual (P3)
  r9: null, r10: null, r10sel: -1, // node selection -> path graphs* (P4)
  r11: null, r12: null, r13: null, // fairness spec -> evaluation -> visual (P5)
  r14: null,           // debiasing graph (edges carry scale)     artifact graph
  rounds: [],          // P6 rounds [{r14, r15, r17, r18, note}] — earlier rounds kept for comparison
  round: -1,
  r16: null,           // classifier (chosen by the human after the first generation)                              selection categorical
  r19: "csv",          // export format                           selection categorical
  showR3: false,
  sel: null,           // selected edge {source,target} in edit modes
  pending: null,       // first node when adding an edge (P2)
  pos: {},             // node positions shared by every graph view
  tableView: "r1",
  busy: null,
  error: null,
  classifiers: [],
};

const STEPS = [
  { n: 1, label: "Discover", ok: () => !!S.r1 },
  { n: 2, label: "Refine graph", ok: () => S.r4.length > 0 },
  { n: 3, label: "Inspect", ok: () => !!S.r6 },
  { n: 4, label: "Paths", ok: () => !!S.r6 },
  { n: 5, label: "Audit", ok: () => !!S.r1 },
  { n: 6, label: "Debias", ok: () => !!S.r6 && !!S.r11 },
  { n: 7, label: "Export", ok: () => S.rounds.some((r) => r.r15) },
];
const DONE = { 1: () => S.r4.length > 0, 2: () => !!S.r6, 3: () => !!S.r8, 4: () => !!S.r10, 5: () => !!S.r12, 6: () => S.rounds.some((r) => r.r17), 7: () => false };

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const clone = (x) => JSON.parse(JSON.stringify(x));
const ekey = (e) => `${e.source}→${e.target}`;

async function api(path, body) {
  const res = await fetch(path, body === undefined ? {} : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail || `Request failed (${res.status})`);
  return data;
}

async function run(label, fn) {
  S.busy = label; S.error = null; render();
  try { await fn(); } catch (e) { S.error = e.message; }
  S.busy = null; render();
}

function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 2600);
}

// ------------------------------------------------------------------ r1 dataset

function setDataset(payload) {
  const keepPos = {};
  Object.assign(S, {
    r1: payload, r2: null, r3: null, r4: [], cur: -1, r6: null, r7: null, r8: null, r9: null, r10: null,
    r11: null, r12: null, r13: null, r14: null, rounds: [], round: -1, pos: keepPos, sel: null, pending: null,
    tableView: "r1", step: 1, showR3: false, r2draft: null, r11draft: null,
  });
  $("#dataset-label").textContent = `${payload.preview.n_rows} rows · ${payload.columns.length} columns`;
}

$("#sample").onclick = () => run("Loading sample…", async () => setDataset(await api("/api/dataset/sample", {})));
$("#file").onchange = (ev) => {
  const f = ev.target.files[0];
  if (!f) return;
  run("Uploading…", async () => {
    const fd = new FormData(); fd.append("file", f);
    const res = await fetch("/api/dataset/upload", { method: "POST", body: fd });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Upload failed");
    setDataset(data);
  });
  ev.target.value = "";
};

const colInfo = (name) => S.r1.columns.find((c) => c.name === name);
const catCols = () => S.r1.columns.filter((c) => c.type === "categorical" && c.values.length >= 2);

// ------------------------------------------------------------------ graph layout and drawing

const VW = 900, VH = 500, R = 24;

function layout(graph) {
  const ids = graph.nodes.map((n) => n.id);
  const missing = ids.filter((id) => !S.pos[id]);
  if (!missing.length) return;
  const role = Object.fromEntries(graph.nodes.map((n) => [n.id, n.role]));
  const layer = Object.fromEntries(ids.map((i) => [i, 0]));
  for (let k = 0; k < ids.length; k++)
    for (const e of graph.edges) if (e.directed !== false) layer[e.target] = Math.max(layer[e.target], layer[e.source] + 1);
  let max = Math.max(0, ...Object.values(layer));
  for (const id of ids) {
    if (role[id] === "sensitive") layer[id] = 0;
    if (role[id] === "target") layer[id] = max + (Object.values(layer).filter((l) => l === max).length > 1 ? 1 : 0);
  }
  max = Math.max(1, ...Object.values(layer));
  const byLayer = {};
  ids.forEach((id) => (byLayer[layer[id]] ||= []).push(id));
  for (const [l, group] of Object.entries(byLayer))
    group.forEach((id, i) => {
      if (!S.pos[id]) S.pos[id] = { x: 70 + (l / max) * (VW - 140), y: ((i + 1) / (group.length + 1)) * VH + (l % 2 ? 18 : -18) };
    });
}

function edgeColor(e) {
  if (e.directed === false) return "#9aa5b1";
  if (e.weight == null) return "#52606d";
  return e.weight >= 0 ? "#3b6fb6" : "#d9822b";
}

function svgGraph(graph, opts = {}) {
  const pos = opts.pos || S.pos;
  const roleColor = { sensitive: "#b8336a", target: "#2f8f6b", feature: "#52606d" };
  const hi = opts.highlight ? new Set(opts.highlight) : null;
  const hiEdges = opts.highlight ? new Set(opts.highlight.slice(1).map((v, i) => `${opts.highlight[i]}→${v}`)) : null;
  let out = `<defs>${["#3b6fb6", "#d9822b", "#52606d", "#1f2933"].map((c) =>
    `<marker id="m${c.slice(1)}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0L10,5L0,10z" fill="${c}"/></marker>`).join("")}</defs>`;
  for (const e of graph.edges) {
    const a = pos[e.source], b = pos[e.target];
    if (!a || !b) continue;
    const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1;
    // slight arc (bend perpendicular to the edge) so edges between collinear nodes do not run through other nodes
    const bend = opts.mini ? 0 : Math.min(0.12 * d, 40);
    const nx = -dy / d, ny = dx / d;
    const cx = (a.x + b.x) / 2 + nx * bend, cy = (a.y + b.y) / 2 + ny * bend;
    const u1 = Math.hypot(cx - a.x, cy - a.y) || 1, u2 = Math.hypot(b.x - cx, b.y - cy) || 1;
    const x1 = a.x + ((cx - a.x) / u1) * R, y1 = a.y + ((cy - a.y) / u1) * R;
    const x2 = b.x - ((b.x - cx) / u2) * (R + 3), y2 = b.y - ((b.y - cy) / u2) * (R + 3);
    const mx = 0.25 * x1 + 0.5 * cx + 0.25 * x2, my = 0.25 * y1 + 0.5 * cy + 0.25 * y2;
    const dpath = `M${x1},${y1}Q${cx},${cy} ${x2},${y2}`;
    const scale = e.scale ?? 1;
    const color = edgeColor(e);
    const w = e.weight == null ? 1.8 : 1.2 + Math.min(Math.abs(e.weight), 1) * 5;
    const isSel = S.sel && ekey(S.sel) === ekey(e) && !opts.mini;
    const dim = hiEdges && !hiEdges.has(ekey(e));
    const marker = e.directed === false ? "" : `marker-end="url(#m${(isSel ? "#1f2933" : color).slice(1)})"`;
    out += `<g class="edge${isSel ? " sel" : ""}${dim ? " dim" : ""}" data-s="${esc(e.source)}" data-t="${esc(e.target)}">
      <path class="hit" d="${dpath}"/>
      <path class="vis" fill="none" d="${dpath}" stroke="${color}" stroke-width="${w}" ${marker}
        opacity="${scale === 0 ? 0.55 : 0.3 + 0.7 * scale}" ${scale === 0 ? 'stroke-dasharray="5 4"' : ""}/>
      ${e.weight != null && !opts.mini ? `<text x="${mx}" y="${my - 5}" text-anchor="middle" font-size="10" fill="#6b7785">${e.weight.toFixed(2)}${scale !== 1 ? ` ×${scale.toFixed(2)}` : ""}</text>` : ""}
      <title>${esc(e.source)} ${e.directed === false ? "—" : "→"} ${esc(e.target)}${e.weight != null ? ` (weight ${e.weight})` : ""}${scale !== 1 ? `, strength ${Math.round(scale * 100)}%` : ""}</title></g>`;
  }
  for (const n of graph.nodes) {
    const p = pos[n.id];
    if (!p) continue;
    const cls = [S.pending === n.id && !opts.mini ? "pending" : "", (opts.selNode === n.id) ? "sel" : "", hi && !hi.has(n.id) ? "dim" : ""].join(" ");
    out += `<g class="node ${cls}" data-id="${esc(n.id)}" transform="translate(${p.x},${p.y})">
      <circle r="${opts.mini ? 9 : R}" fill="${roleColor[n.role] || "#52606d"}"/>
      <text y="${opts.mini ? 22 : R + 14}" text-anchor="middle" fill="#1f2933">${esc(n.id)}</text>
      <title>${esc(n.id)} (${n.type}, ${n.role})</title></g>`;
  }
  return out;
}

function currentGraph() {
  switch (S.step) {
    case 1: return S.showR3 || !S.r4.length ? S.r3 : S.r4[0].graph;
    case 2: return S.r4[S.cur]?.graph;
    case 3: case 4: return S.r6;
    case 5: return S.r6 || S.r4[S.cur]?.graph || S.r3;
    case 6: case 7: return S.r14;
  }
}

function drawMain() {
  const svg = $("#graph");
  svg.setAttribute("viewBox", `0 0 ${VW} ${VH + 30}`);
  const g = currentGraph();
  if (!g) {
    svg.innerHTML = `<text x="${VW / 2}" y="${VH / 2}" text-anchor="middle" fill="#9aa5b1" font-size="14">${S.r1 ? "Specify the discovery settings and run discovery to see the causal graph." : "Load a dataset to begin."}</text>`;
    return;
  }
  layout(g);
  const highlight = S.step === 4 && S.r10 && S.r10sel >= 0 ? S.r10[S.r10sel].path : null;
  const selNode = S.step === 3 && S.r7?.kind === "node" ? S.r7.node : S.step === 4 ? S.r9?.node : null;
  if (S.step === 3 && S.r7?.kind === "edge") S.sel = S.r7;
  svg.innerHTML = svgGraph(g, { highlight, selNode });
}

// drag nodes, click nodes/edges
(function wireGraph() {
  const svg = $("#graph");
  let drag = null;
  const pt = (ev) => {
    const p = svg.createSVGPoint(); p.x = ev.clientX; p.y = ev.clientY;
    return p.matrixTransform(svg.getScreenCTM().inverse());
  };
  svg.addEventListener("mousedown", (ev) => {
    const node = ev.target.closest(".node");
    if (node) { drag = { id: node.dataset.id, start: pt(ev), moved: false }; ev.preventDefault(); }
  });
  window.addEventListener("mousemove", (ev) => {
    if (!drag) return;
    const p = pt(ev);
    if (Math.hypot(p.x - drag.start.x, p.y - drag.start.y) > 4) drag.moved = true;
    if (drag.moved) { S.pos[drag.id] = { x: Math.max(R, Math.min(VW - R, p.x)), y: Math.max(R, Math.min(VH, p.y)) }; drawMain(); }
  });
  window.addEventListener("mouseup", () => {
    if (drag && !drag.moved) onNodeClick(drag.id);
    drag = null;
  });
  svg.addEventListener("click", (ev) => {
    const edge = ev.target.closest(".edge");
    if (edge) return onEdgeClick({ source: edge.dataset.s, target: edge.dataset.t });
    if (!ev.target.closest(".node")) { S.pending = null; S.sel = null; render(); }
  });
})();

// ------------------------------------------------------------------ interactions per step

function onNodeClick(id) {
  if (S.step === 2) {               // P2 human modify: add edge pending -> id
    if (!S.pending || S.pending === id) { S.pending = S.pending === id ? null : id; S.sel = null; return render(); }
    const src = S.pending; S.pending = null;
    const g = S.r4[S.cur].graph;
    if (g.edges.some((e) => (e.source === src && e.target === id) || (e.source === id && e.target === src)))
      return toast("These nodes are already connected — select the edge to reverse it.") || render();
    const next = clone(g); next.edges.push({ source: src, target: id, directed: true });
    return modifyR4(next, `added ${src} → ${id}`);
  }
  if (S.step === 3) return translateSelection({ kind: "node", node: id });   // P3 human select
  if (S.step === 4) return extractPaths(id);                                 // P4 human select
}

function onEdgeClick(e) {
  if (S.step === 2 || S.step === 6) { S.sel = e; S.pending = null; return render(); }
  if (S.step === 3) return translateSelection({ kind: "edge", ...e });
}

// P2: human modify -> tool_3 evaluate (new version r4_k with score r5)
function modifyR4(graph, note) {
  S.sel = null;
  run("Scoring the edited graph…", async () => {
    const res = await api("/api/p2/evaluate", { table_id: S.r1.table_id, graph });
    S.r4.push({ graph: res.r4, r5: res.r5, note, from: S.cur });
    S.cur = S.r4.length - 1;
  });
}

function deleteSelEdge() {
  const g = clone(S.r4[S.cur].graph);
  g.edges = g.edges.filter((e) => ekey(e) !== ekey(S.sel));
  modifyR4(g, `removed ${ekey(S.sel)}`);
}
function reverseSelEdge() {
  const g = clone(S.r4[S.cur].graph);
  const e = g.edges.find((x) => ekey(x) === ekey(S.sel));
  [e.source, e.target] = [e.target, e.source];
  modifyR4(g, `reversed to ${ekey(e)}`);
}

function translateSelection(sel) {
  S.r7 = sel; S.sel = sel.kind === "edge" ? sel : null;
  run("Rendering…", async () => {
    S.r8 = (await api("/api/p3/translate", { table_id: S.r1.table_id, graph: S.r6, selection: sel })).r8;
  });
}

function extractPaths(node) {
  S.r9 = { node }; S.r10sel = -1;
  run("Extracting paths…", async () => {
    const target = S.r6.nodes.find((n) => n.role === "target")?.id || S.r11?.target || null;
    S.r10 = (await api("/api/p4/extract", { graph: S.r6, selection: S.r9, target })).r10;
  });
}

// ------------------------------------------------------------------ panels

function panelDiscover() {
  if (!S.r1) return `<h2>Discover</h2><p class="hint">Upload a CSV file or load the sample dataset to begin.</p>`;
  const cols = S.r1.columns.map((c) => c.name);
  const spec = S.r2 || {
    columns: cols,
    target: (catCols().filter((c) => c.values.length === 2).pop() || {}).name || "",
    sensitive: [], alpha: 0.05, max_cond: 3,
  };
  S.r2draft = S.r2draft || spec;
  const d = S.r2draft;
  const chips = (name, list, sel) => `<div class="chips">${list.map((c) =>
    `<label class="${sel.includes(c) ? "on" : ""}"><input type="checkbox" name="${name}" value="${esc(c)}" ${sel.includes(c) ? "checked" : ""}/>${esc(c)}</label>`).join("")}</div>`;
  return `<h2>1 · Discover the causal graph</h2>
    <p class="hint">Specify which columns to model and what is known about them. The PC algorithm extracts a skeleton
    from conditional-independence tests; the remaining directions are then oriented and a linear structural model is fitted.</p>
    <div class="field"><label>Columns</label>${chips("columns", cols, d.columns)}</div>
    <div class="field"><label>Target (outcome — has no effects)</label>
      <select id="f-target"><option value="">(none)</option>${d.columns.map((c) => `<option ${c === d.target ? "selected" : ""}>${esc(c)}</option>`).join("")}</select></div>
    <div class="field"><label>Sensitive attributes (have no causes)</label>${chips("sensitive", d.columns.filter((c) => c !== d.target), d.sensitive)}</div>
    <div class="row">
      <div class="field"><label>Significance α</label><input id="f-alpha" type="number" min="0.001" max="0.2" step="0.005" value="${d.alpha}"/></div>
      <div class="field"><label>Max. conditioning set</label><input id="f-maxc" type="number" min="0" max="5" step="1" value="${d.max_cond}"/></div>
    </div>
    <div class="actions"><button class="primary" id="b-discover">${S.r4.length ? "Re-run discovery" : "Run discovery"}</button></div>
    ${S.r3 ? `<h3>Result</h3><p>${S.r3.edges.filter((e) => e.directed).length} directed and ${S.r3.edges.filter((e) => !e.directed).length} undirected edges extracted (r3).
      ${S.r4.length ? `Trained graph r4₁ has BIC <b class="bic">${S.r4[0].r5}</b>.` : ""}</p>
      <div class="actions"><button class="small" id="b-next2" ${S.r4.length ? "" : "disabled"}>Refine graph →</button></div>` : ""}`;
}

function bindDiscover() {
  if (!S.r1) return;
  const d = S.r2draft;
  document.querySelectorAll('input[name="columns"], input[name="sensitive"]').forEach((el) => (el.onchange = () => {
    const list = d[el.name];
    el.checked ? list.push(el.value) : list.splice(list.indexOf(el.value), 1);
    if (el.name === "columns") { if (!d.columns.includes(d.target)) d.target = ""; d.sensitive = d.sensitive.filter((s) => d.columns.includes(s)); }
    render();
  }));
  $("#f-target").onchange = (ev) => { d.target = ev.target.value; d.sensitive = d.sensitive.filter((s) => s !== d.target); render(); };
  $("#f-alpha").onchange = (ev) => (d.alpha = +ev.target.value);
  $("#f-maxc").onchange = (ev) => (d.max_cond = +ev.target.value);
  $("#b-discover").onclick = () => {
    if (S.r6 && !confirm("Re-running discovery discards the refined and committed graphs. Continue?")) return;
    const r2 = { ...clone(d), target: d.target || null, columns: S.r1.columns.map((c) => c.name).filter((c) => d.columns.includes(c)) };
    run("Extracting skeleton (PC algorithm)…", async () => {
      // P1: human specify -> tool_1 extract -> tool_2 train
      const r3 = (await api("/api/p1/extract", { table_id: S.r1.table_id, spec: r2 })).r3;
      Object.assign(S, { r2, r3, r4: [], cur: -1, r6: null, r8: null, r10: null, r14: null, rounds: [], round: -1, pos: {}, showR3: true });
      S.busy = "Training structural model…"; render();
      const res = await api("/api/p1/train", { table_id: S.r1.table_id, graph: r3 });
      S.r4 = [{ graph: res.r4, r5: res.r5, note: "trained from discovery", from: -1 }];
      S.cur = 0; S.showR3 = false;
    });
  };
  const n2 = $("#b-next2"); if (n2) n2.onclick = () => go(2);
}

function panelRefine() {
  const v = S.r4[S.cur];
  const base = S.r4[0].r5;
  return `<h2>2 · Refine the causal graph</h2>
    <p class="hint">Click two nodes to add an edge from the first to the second. Click an edge to delete or reverse it.
    Every edit is scored (BIC, lower is better) and kept as a version; pick any version to continue from it.</p>
    ${S.pending ? `<div class="edge-editor">Adding an edge from <b>${esc(S.pending)}</b> — click the effect node. <button class="small" id="b-cancel">Cancel</button></div>` : ""}
    ${S.sel ? `<div class="edge-editor"><b>${esc(ekey(S.sel))}</b>
      <div class="actions"><button id="b-del">Delete edge</button><button id="b-rev">Reverse edge</button></div></div>` : ""}
    <h3>Versions</h3>
    <div class="versions">${S.r4.map((x, i) => {
      const dl = x.r5 - (x.from >= 0 ? S.r4[x.from].r5 : base);
      return `<div class="v ${i === S.cur ? "current" : ""}" data-i="${i}"><b>v${i + 1}</b>
        <span class="note" title="${esc(x.note)}">${esc(x.note)}${x.from >= 0 ? ` (from v${x.from + 1})` : ""}</span>
        <span class="bic">${x.r5.toFixed(1)}</span>
        <span class="delta ${i === 0 ? "" : dl <= 0 ? "good" : "bad"}">${i === 0 ? "" : (dl > 0 ? "+" : "") + dl.toFixed(1)}</span></div>`;
    }).join("")}</div>
    <p class="caption">Current: v${S.cur + 1}, BIC ${v.r5.toFixed(1)} (${(v.r5 - base).toFixed(1)} vs. v1).</p>
    <div class="actions">
      <button class="primary" id="b-commit">Use v${S.cur + 1} as the causal graph</button>
    </div>
    ${S.r6 ? `<p class="caption">A causal graph is committed (${S.r6.edges.length} edges). Committing again replaces it and resets debiasing.</p>` : ""}`;
}

function bindRefine() {
  document.querySelectorAll(".versions .v").forEach((el) => (el.onclick = () => { S.cur = +el.dataset.i; S.sel = null; S.pending = null; render(); }));
  const c = $("#b-cancel"); if (c) c.onclick = () => { S.pending = null; render(); };
  const d = $("#b-del"); if (d) d.onclick = deleteSelEdge;
  const r = $("#b-rev"); if (r) r.onclick = reverseSelEdge;
  $("#b-commit").onclick = () => {     // P2 human select -> r6
    S.r6 = clone(S.r4[S.cur].graph);
    S.r14 = null; S.rounds = []; S.round = -1; S.r8 = null; S.r7 = null; S.r10 = null; S.r9 = null;
    toast(`Committed v${S.cur + 1} as the causal graph.`);
    go(3);
  };
}

function panelInspect() {
  return `<h2>3 · Inspect relationships</h2>
    <p class="hint">Click a node to see its distribution or an edge to see how the cause relates to the effect in the data.</p>
    ${S.r8 ? `<div class="chart">${S.r8.svg}</div><p class="caption">${esc(S.r8.caption)}</p>` : `<p class="loading">Nothing selected yet.</p>`}`;
}

function panelPaths() {
  const pos = (p) => Object.fromEntries(p.path.map((v, i) => [v, { x: 30 + (i * 330) / Math.max(p.path.length - 1, 1), y: 18 }]));
  return `<h2>4 · Causal paths</h2>
    <p class="hint">Click a node to extract every directed path through it (from its root causes to the target).
    The path effect is the product of standardized edge weights.</p>
    ${S.r9 ? `<p>Paths through <b>${esc(S.r9.node)}</b>: ${S.r10 ? S.r10.length : "…"}</p>` : ""}
    <div class="gallery">${(S.r10 || []).map((p, i) => `<div class="card ${i === S.r10sel ? "on" : ""}" data-i="${i}">
      <svg viewBox="0 0 390 46" width="100%">${svgGraph(p, { pos: pos(p), mini: true })}</svg>
      <div class="meta">${p.path.length - 1} edge(s) · path effect ${p.effect >= 0 ? "+" : ""}${p.effect.toFixed(3)}</div></div>`).join("")}</div>
    ${S.r10 && !S.r10.length ? `<p class="loading">No directed paths pass through this node.</p>` : ""}`;
}

function bindPaths() {
  document.querySelectorAll(".gallery .card").forEach((el) => (el.onclick = () => { S.r10sel = S.r10sel === +el.dataset.i ? -1 : +el.dataset.i; render(); }));
}

function defaultR11() {
  const cats = catCols();
  const target = S.r2?.target && colInfo(S.r2.target)?.type === "categorical" ? S.r2.target : (cats.filter((c) => c.values.length === 2).pop() || cats[0] || {}).name;
  const sensitive = (S.r2?.sensitive || []).find((s) => colInfo(s)?.type === "categorical") || (cats.find((c) => c.name !== target) || {}).name;
  const tv = colInfo(target)?.values || [], sv = colInfo(sensitive)?.values || [];
  return { target, positive: tv.includes("Yes") ? "Yes" : tv.includes("1") ? "1" : tv[tv.length - 1], sensitive, privileged: sv[0] };
}

function panelAudit() {
  if (catCols().length < 2) return `<h2>5 · Audit</h2><p class="err">The audit needs a categorical target and a categorical sensitive attribute (≤ 20 values).</p>`;
  const d = (S.r11draft ||= S.r11 ? clone(S.r11) : defaultR11());
  const opts = (list, v) => list.map((x) => `<option ${String(x) === String(v) ? "selected" : ""}>${esc(x)}</option>`).join("");
  const names = catCols().map((c) => c.name);
  const m = S.r12;
  return `<h2>5 · Fairness audit</h2>
    <p class="hint">Specify the outcome and the protected group. A logistic-regression classifier is trained on 70% of
    the original rows and evaluated on the other 30%.</p>
    <div class="row">
      <div class="field"><label>Target</label><select id="a-target">${opts(names, d.target)}</select></div>
      <div class="field"><label>Positive outcome</label><select id="a-pos">${opts(colInfo(d.target)?.values || [], d.positive)}</select></div>
    </div>
    <div class="row">
      <div class="field"><label>Sensitive attribute</label><select id="a-sens">${opts(names.filter((n) => n !== d.target), d.sensitive)}</select></div>
      <div class="field"><label>Privileged group</label><select id="a-priv">${opts(colInfo(d.sensitive)?.values || [], d.privileged)}</select></div>
    </div>
    <div class="actions"><button class="primary" id="b-audit">Run audit</button></div>
    ${m ? `<div class="chart">${S.r13}</div>${metricTable(m, ["original"])}
      <div class="actions"><button class="small" id="b-next6" ${S.r6 ? "" : "disabled"}>Debias with the causal graph →</button></div>
      ${S.r6 ? "" : `<p class="caption">Commit a causal graph (step 2) to debias.</p>`}` : ""}`;
}

function bindAudit() {
  if (catCols().length < 2) return;
  const d = S.r11draft;
  const set = (k, v) => {
    d[k] = v;
    if (k === "target") { const vals = colInfo(v).values; d.positive = vals[vals.length - 1]; if (d.sensitive === v) d.sensitive = catCols().find((c) => c.name !== v).name; }
    if (k === "target" || k === "sensitive") d.privileged = colInfo(d.sensitive).values[0];
    render();
  };
  $("#a-target").onchange = (e) => set("target", e.target.value);
  $("#a-pos").onchange = (e) => set("positive", e.target.value);
  $("#a-sens").onchange = (e) => set("sensitive", e.target.value);
  $("#a-priv").onchange = (e) => set("privileged", e.target.value);
  $("#b-audit").onclick = () => run("Training and scoring…", async () => {   // P5: specify -> evaluate -> translate
    const r11 = clone(d);
    const res = await api("/api/p5/evaluate", { table_id: S.r1.table_id, spec: r11 });
    if (S.r11 && JSON.stringify(S.r11) !== JSON.stringify(r11)) { S.rounds.forEach((r) => { r.r17 = null; r.r18 = null; }); }
    Object.assign(S, { r11, r12: res.r12, r13: res.r13 });
  });
  const n = $("#b-next6"); if (n) n.onclick = () => go(6);
}

function metricTable(ev, series) {
  const better = (m, a, b) => Math.abs(b - m.ideal) < Math.abs(a - m.ideal) - 1e-9 ? "better" : Math.abs(b - m.ideal) > Math.abs(a - m.ideal) + 1e-9 ? "worse" : "";
  return `<table class="metrics"><tr><th>Metric</th><th>Ideal</th>${series.map((s) => `<th>${s}</th>`).join("")}</tr>
    ${ev.metrics.map((m) => `<tr title="${esc(m.description)}"><td>${esc(m.label)}</td><td>${m.ideal}</td>
      ${series.map((s, i) => `<td class="${i ? better(m, ev[series[0]][m.key], ev[s][m.key]) : ""}">${ev[s][m.key].toFixed(3)}</td>`).join("")}</tr>`).join("")}</table>`;
}

function ensureR14() {
  if (!S.r14 && S.r6) S.r14 = { nodes: clone(S.r6.nodes), edges: S.r6.edges.map((e) => ({ ...e, scale: 1 })) };
}
const r14Edits = (g) => g.edges.filter((e) => (e.scale ?? 1) !== 1).map((e) => `${ekey(e)} ${e.scale === 0 ? "removed" : Math.round(e.scale * 100) + "%"}`);

function panelDebias() {
  ensureR14();
  const edits = r14Edits(S.r14);
  const sel = S.sel && S.r14.edges.find((e) => ekey(e) === ekey(S.sel));
  const rd = S.rounds[S.round];
  const latest = S.rounds[S.rounds.length - 1];
  const dirty = !latest || JSON.stringify(latest.r14.edges) !== JSON.stringify(S.r14.edges);
  return `<h2>6 · Debias the data</h2>
    <p class="hint">Weaken or remove the edges that carry unfair influence (for example, edges out of
    <b>${esc(S.r11.sensitive)}</b>). The data are then regenerated from the edited structural model, keeping each
    row's own noise, and a classifier trained on them is compared with one trained on the original data.</p>
    ${sel ? `<div class="edge-editor"><b>${esc(ekey(sel))}</b> · weight ${sel.weight?.toFixed(3) ?? "?"}
      <div class="row"><input id="d-scale" type="range" min="0" max="1" step="0.05" value="${sel.scale}"/><span style="flex:0 0 46px">${Math.round(sel.scale * 100)}%</span></div>
      <div class="actions"><button class="small" id="d-cut">Remove</button><button class="small" id="d-restore">Restore</button></div></div>`
      : `<p class="caption">Click an edge to change its strength.</p>`}
    <div class="actions"><button class="small" id="d-cutsens">Remove all edges out of ${esc(S.r11.sensitive)}</button>
      <button class="small" id="d-reset" ${edits.length ? "" : "disabled"}>Reset edits</button></div>
    <p class="caption">${edits.length ? "Edits: " + edits.map(esc).join(", ") : "No edits yet."}</p>
    <div class="actions"><button class="primary" id="d-exec" ${edits.length && dirty ? "" : "disabled"}>${S.rounds.length ? "Generate again" : "Generate debiased data"}</button></div>
    ${S.rounds.length ? `<h3>Evaluate</h3>
      <div class="row"><div class="field"><label>Classifier</label><select id="d-clf">${S.r16 ? "" : `<option value="" selected disabled>Choose a classifier…</option>`}${S.classifiers.map((c) =>
        `<option value="${c.key}" ${c.key === S.r16 ? "selected" : ""}>${esc(c.label)}</option>`).join("")}</select></div>
        <div style="flex:0 0 auto;padding-top:14px"><button id="d-eval" ${rd && S.r16 ? "" : "disabled"}>Evaluate round ${S.round + 1}</button></div></div>
      ${rd?.r18 ? `<div class="chart">${rd.r18}</div>${metricTable(rd.r17, ["original", "debiased"])}
        <p class="caption">Classifier: ${esc(S.classifiers.find((c) => c.key === rd.r17.classifier)?.label || rd.r17.classifier)}. Accuracy and F1 use the true labels of the held-out rows.</p>` : rd ? `<p class="loading">Choose a classifier and evaluate this round.</p>` : ""}
      <h3>Rounds</h3>
      <div class="versions">${S.rounds.map((r, i) => `<div class="v ${i === S.round ? "current" : ""}" data-i="${i}"><b>#${i + 1}</b>
        <span class="note" title="${esc(r.note)}">${esc(r.note)}</span>
        <span class="bic">${r.r17 ? "SPD " + r.r17.debiased.statistical_parity_diff.toFixed(3) : "—"}</span>
        <span class="bic">${r.r17 ? "acc " + r.r17.debiased.accuracy.toFixed(3) : ""}</span></div>`).join("")}</div>
      <div class="actions">${rd ? `<button class="small" id="d-load">Load round ${S.round + 1} edits</button>` : ""}
        <button class="small" id="d-next7">Export →</button></div>` : ""}`;
}

function bindDebias() {
  const setScale = (v) => { const e = S.r14.edges.find((x) => ekey(x) === ekey(S.sel)); e.scale = v; render(); };
  const sc = $("#d-scale");
  if (sc) { sc.oninput = (ev) => { const e = S.r14.edges.find((x) => ekey(x) === ekey(S.sel)); e.scale = +ev.target.value; drawMain(); ev.target.nextElementSibling.textContent = Math.round(e.scale * 100) + "%"; }; sc.onchange = () => render(); }
  const cut = $("#d-cut"); if (cut) cut.onclick = () => setScale(0);
  const rs = $("#d-restore"); if (rs) rs.onclick = () => setScale(1);
  $("#d-cutsens").onclick = () => { S.r14.edges.forEach((e) => { if (e.source === S.r11.sensitive) e.scale = 0; }); render(); };
  $("#d-reset").onclick = () => { S.r14.edges.forEach((e) => (e.scale = 1)); render(); };
  $("#d-exec").onclick = () => run("Regenerating data from the edited model…", async () => {   // P6 tool_5 execute
    const r14 = clone(S.r14);
    const r15 = await api("/api/p6/execute", { table_id: S.r1.table_id, graph: r14 });
    S.rounds.push({ r14, r15, r17: null, r18: null, note: r14Edits(r14).join(", ") });
    S.round = S.rounds.length - 1; S.tableView = "r15";
    if (S.r16) { S.busy = "Training and comparing classifiers…"; render(); await evaluateRound(); }
  });
  const clf = $("#d-clf"); if (clf) clf.onchange = (ev) => { S.r16 = ev.target.value; run("Training and comparing classifiers…", evaluateRound); };  // human select r16
  const ev = $("#d-eval"); if (ev) ev.onclick = () => run("Training and comparing classifiers…", evaluateRound);
  document.querySelectorAll(".versions .v").forEach((el) => (el.onclick = () => { S.round = +el.dataset.i; S.tableView = "r15"; render(); }));
  const ld = $("#d-load"); if (ld) ld.onclick = () => { S.r14 = clone(S.rounds[S.round].r14); render(); };
  const n7 = $("#d-next7"); if (n7) n7.onclick = () => go(7);
}

async function evaluateRound() {   // P6 tool_6 evaluate -> tool_7 translate
  const rd = S.rounds[S.round];
  const res = await api("/api/p6/evaluate", { table_id: S.r1.table_id, debiased_id: rd.r15.table_id, spec: S.r11, classifier: S.r16 });
  rd.r17 = res.r17; rd.r18 = res.r18;
}

function panelExport() {
  const rd = S.rounds[S.round] || S.rounds.filter((r) => r.r15).pop();
  return `<h2>7 · Export the debiased data</h2>
    <p class="hint">Exports the dataset generated in round ${S.rounds.indexOf(rd) + 1} (${esc(rd.note)}).</p>
    <div class="field"><label>Format</label><div class="chips">${["csv", "tsv", "json"].map((f) =>
      `<label class="${S.r19 === f ? "on" : ""}"><input type="radio" name="fmt" value="${f}" ${S.r19 === f ? "checked" : ""}/>${f.toUpperCase()}</label>`).join("")}</div></div>
    <div class="actions"><a class="btn" id="x-dl" href="/api/p7/export/${rd.r15.table_id}?fmt=${S.r19}" download="debiased.${S.r19}">Download debiased.${S.r19}</a></div>
    <p class="caption">${rd.r15.preview.n_rows} rows · ${rd.r15.columns.length} columns.</p>`;
}

function bindExport() {
  document.querySelectorAll('input[name="fmt"]').forEach((el) => (el.onchange = () => { S.r19 = el.value; render(); }));
}

// ------------------------------------------------------------------ toolbar, table, shell

function toolbar() {
  const t = $("#graph-toolbar");
  const g = currentGraph();
  let html = "";
  if (S.step === 1 && S.r3 && S.r4.length)
    html = `<label><input type="checkbox" id="t-r3" ${S.showR3 ? "checked" : ""}/> show extracted skeleton (before training)</label>`;
  else if (S.step === 2) html = `Editing <b>v${S.cur + 1}</b> · click node → node to add an edge · click an edge to delete or reverse`;
  else if (S.step === 3) html = "Click a node or edge to inspect it";
  else if (S.step === 4) html = "Click a node to extract its causal paths";
  else if (S.step === 5) html = g ? "Causal graph (read-only)" : "";
  else if (S.step >= 6) html = "Debiasing graph · edge opacity shows strength · dashed = removed";
  html += `<span style="margin-left:auto"><button class="small" id="t-relayout" ${g ? "" : "disabled"}>Re-layout</button></span>`;
  t.innerHTML = html;
  const r3 = $("#t-r3"); if (r3) r3.onchange = (ev) => { S.showR3 = ev.target.checked; render(); };
  $("#t-relayout").onclick = () => { S.pos = {}; render(); };
}

function drawTable() {
  const view = S.tableView === "r15" && S.rounds[S.round] ? "r15" : "r1";
  const tog = $("#table-toggle");
  tog.innerHTML = S.rounds.length ? `<button class="small ${view === "r1" ? "primary" : ""}" data-v="r1">Original</button>
    <button class="small ${view === "r15" ? "primary" : ""}" data-v="r15">Debiased (round ${S.round + 1})</button>` : "";
  tog.querySelectorAll("button").forEach((b) => (b.onclick = () => { S.tableView = b.dataset.v; drawTable(); }));
  if (!S.r1) { $("#table-wrap").innerHTML = ""; $("#table-title").textContent = "Data"; return; }
  const p = view === "r15" ? S.rounds[S.round].r15.preview : S.r1.preview;
  const orig = S.r1.preview;
  $("#table-title").textContent = view === "r15" ? `Debiased data (first ${p.rows.length} of ${p.n_rows} rows; changed cells highlighted)` : `Original data (first ${p.rows.length} of ${p.n_rows} rows)`;
  $("#table-wrap").innerHTML = `<table><tr>${p.columns.map((c) => `<th>${esc(c)}</th>`).join("")}</tr>
    ${p.rows.map((r, i) => `<tr>${r.map((v, j) => `<td class="${view === "r15" && orig.rows[i][j] !== v ? "changed" : ""}" ${view === "r15" && orig.rows[i][j] !== v ? `title="original: ${esc(orig.rows[i][j])}"` : ""}>${esc(v)}</td>`).join("")}</tr>`).join("")}</table>`;
}

function go(n) {
  const s = STEPS[n - 1];
  if (!s.ok()) return;
  S.step = n; S.sel = null; S.pending = null;
  if (n === 6) ensureR14();
  if (n === 7 && S.round < 0) S.round = S.rounds.length - 1;
  render();
}

const PANELS = {
  1: [panelDiscover, bindDiscover], 2: [panelRefine, bindRefine], 3: [panelInspect, () => {}], 4: [panelPaths, bindPaths],
  5: [panelAudit, bindAudit], 6: [panelDebias, bindDebias], 7: [panelExport, bindExport],
};

function render() {
  $("#steps").innerHTML = STEPS.map((s) => `<button data-n="${s.n}" class="${S.step === s.n ? "active" : ""} ${DONE[s.n]() ? "done" : ""}" ${s.ok() ? "" : "disabled"}><span class="n">${s.n}</span>${s.label}</button>`).join("");
  document.querySelectorAll("#steps button").forEach((b) => (b.onclick = () => go(+b.dataset.n)));
  const [panel, bind] = PANELS[S.step];
  $("#panel").innerHTML = panel() + (S.busy ? `<p class="loading">${esc(S.busy)}</p>` : "") + (S.error ? `<p class="err">${esc(S.error)}</p>` : "");
  bind();
  if (S.busy) document.querySelectorAll("#panel button").forEach((b) => (b.disabled = true));
  toolbar();
  drawMain();
  drawTable();
}

api("/api/classifiers").then((c) => { S.classifiers = c; render(); });
render();
