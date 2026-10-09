// System X frontend: dataset panel, SVG graph editor (P1/P6), node inspector, process tabs (P4, P5, P7, P8, P9).
"use strict";
const $ = (s) => document.querySelector(s);
const NODE_W = 178, NODE_H = 56;
let S = null;            // server state (all representations)
let G = { nodes: [], edges: [] };   // working copy of graph being composed / modified
let sel = null;          // {type:'node'|'edge', id}
let busy = false, pollTimer = null;

const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// ---------- API ----------
async function api(path, body = {}, { quiet = false } = {}) {
  if (busy) return null;
  if (!quiet) setBusy(true);
  try {
    const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json();
    if (j.state) applyState(j.state);
    if (!j.ok) showError(j.error);
    return j.ok ? j.result : null;
  } catch (e) { showError(String(e)); return null; }
  finally { if (!quiet) setBusy(false); }
}
function setBusy(b) {
  busy = b;
  $("#busy").hidden = !b;
  document.querySelectorAll("button:not(#tabs button), input, textarea, select").forEach((el) => {
    if (b) { el.dataset.was = el.disabled ? "1" : ""; el.disabled = true; }
    else el.disabled = el.dataset.was === "1";
  });
  clearInterval(pollTimer);
  if (b) pollTimer = setInterval(async () => {
    try {
      const st = await (await fetch("/api/state")).json();
      const last = st.log[st.log.length - 1];
      $("#busy-text").textContent = last ? `${last.step}: ${last.detail}` : "working…";
    } catch (_) { /* state mid-update; try again next tick */ }
  }, 1500);
  else { $("#busy-text").textContent = "working…"; render(); }
}
function showError(msg) { const e = $("#error"); e.textContent = "⚠ " + msg + "   (click to dismiss)"; e.hidden = false; }
$("#error").onclick = () => ($("#error").hidden = true);

function applyState(st) {
  S = st;
  G = JSON.parse(JSON.stringify(st.graph));
  if (sel && sel.type === "node" && !G.nodes.find((n) => n.id === sel.id)) sel = null;
  render();
}
async function pushGraph(requirements) {
  return api("/api/graph", { graph: G, requirements }, { quiet: true });
}

// ---------- rendering helpers ----------
function highlight(code) {
  const src = String(code ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const re = /(#[^\n]*)|("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')|\b(def|return|if|else|elif|for|while|in|not|and|or|import|from|as|with|try|except|raise|lambda|None|True|False|is|class|pass|continue|break|yield|assert|finally)\b|\b(\d+(?:\.\d+)?)\b|\b([A-Za-z_]\w*)(?=\()/g;
  return src.replace(re, (m, com, str, kw, num, fn) =>
    com ? `<span class="com">${com}</span>` : str ? `<span class="str">${str}</span>` : kw ? `<span class="kw">${kw}</span>`
      : num ? `<span class="num">${num}</span>` : `<span class="fn">${fn}</span>`);
}
const codeBlock = (c) => `<pre class="code">${highlight(c)}</pre>`;
function splitTable(split, maxRows = 50) {
  if (!split || !split.columns) return "";
  const head = split.columns.map((c) => `<th>${esc(c)}</th>`).join("");
  const rows = split.data.slice(0, maxRows).map((r) => `<tr>${r.map((v) => `<td>${esc(v === null ? "∅" : v)}</td>`).join("")}</tr>`).join("");
  return `<div class="table-wrap"><table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>`;
}
const badge = (s) => `<span class="badge ${esc(String(s).split(" ")[0])}">${esc(s)}</span>`;
const img = (p) => `<img src="/files/${encodeURI(p)}?v=${S.versions.values}" alt="${esc(p)}">`;

function valueView(v) {
  if (!v) return '<span class="muted">Not executed yet.</span>';
  if (v.status === "error") return `${badge("error")}<pre class="code err">${esc(v.error)}</pre>`;
  if (v.status === "skipped") return `${badge("skipped")} <span class="muted">${esc(v.reason)}</span>`;
  let h = `<div class="kv"><span>type</span><b>${esc(v.type)}</b>`;
  if (v.shape) h += `<span>shape</span><span>${esc(v.shape.join(" × "))}</span>`;
  if ("value" in v) h += `<span>value</span><b>${esc(JSON.stringify(v.value))}</b>`;
  h += "</div>";
  if (v.preview) h += splitTable(v.preview, 15);
  if (v.repr) h += `<pre class="code">${esc(v.repr)}</pre>`;
  if (v.describe) {
    const cols = Object.keys(v.describe), stats = Object.keys(v.describe[cols[0]] || {});
    h += `<details><summary>describe()</summary><div class="table-wrap"><table><tr><th></th>${cols.map((c) => `<th>${esc(c)}</th>`).join("")}</tr>${stats.map((s) => `<tr><th>${s}</th>${cols.map((c) => `<td>${esc(v.describe[c][s])}</td>`).join("")}</tr>`).join("")}</table></div></details>`;
  }
  return h;
}

// ---------- main render ----------
function render() {
  if (!S) return;
  const v = S.versions;
  $("#versions").innerHTML = `<span>graph v${v.graph}</span><span>requirements v${v.requirements}</span><span>code v${v.codes}</span><span>run #${v.values}</span>`;
  renderDataset(); renderGraph(); renderInspector(); renderTabs();
  const hasCode = Object.keys(S.codes).length > 0;
  if (!busy) {
    $("#generate").disabled = !S.dataset;
    $("#generate").textContent = hasCode ? "Regenerate pipeline" : "Generate pipeline";
    $("#sync").disabled = !S.dirty;
    $("#rerun").disabled = !hasCode;
    $("#add-node").disabled = !S.dataset;
  }
}

function renderDataset() {
  const d = S.dataset;
  $("#dataset-info").innerHTML = d ? `<b>${esc(d.name)}</b> · ${d.n_rows} rows · ${Object.keys(d.dtypes).length} columns` : "No dataset loaded.";
  $("#dataset-table").innerHTML = d ? splitTable(d.preview) : "";
}

function renderGraph() {
  const eg = $("#edges"), ng = $("#nodes");
  const byId = Object.fromEntries(G.nodes.map((n) => [n.id, n]));
  eg.innerHTML = G.edges.map((e, i) => {
    const a = byId[e.source], b = byId[e.target];
    if (!a || !b) return "";
    const x1 = a.x + NODE_W, y1 = a.y + NODE_H / 2, x2 = b.x - 2, y2 = b.y + NODE_H / 2, mx = (x1 + x2) / 2;
    const d = `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`;
    const s = sel && sel.type === "edge" && sel.id === i ? " selected" : "";
    return `<path class="edge${s}" d="${d}"/><path class="edge-hit" data-edge="${i}" d="${d}"/>`;
  }).join("");
  ng.innerHTML = G.nodes.map((n) => {
    const val = S.node_values[n.id];
    const status = n.kind === "dataset" ? "dataset" : val ? val.status : "";
    const plots = (S.node_plots[n.id] || []).length;
    const ot = S.output_types[n.id] ? S.output_types[n.id].split("#")[0].trim() : (n.kind === "dataset" ? "pd.DataFrame" : "");
    const s = sel && sel.type === "node" && sel.id === n.id ? " selected" : "";
    const label = n.label.length > 24 ? n.label.slice(0, 23) + "…" : n.label;
    return `<g class="node ${n.kind === "dataset" ? "dataset" : ""} ${status}${s}" data-node="${esc(n.id)}" transform="translate(${n.x},${n.y})">
      <rect width="${NODE_W}" height="${NODE_H}"></rect>
      <text x="10" y="20">${esc(label)}</text>
      <text class="meta" x="10" y="37">${esc(ot.slice(0, 30))}</text>
      <text class="meta" x="10" y="50">${status && status !== "dataset" ? esc(status) : ""}${plots ? ` · ${plots} plot${plots > 1 ? "s" : ""}` : ""}</text>
      <circle class="port" data-port="${esc(n.id)}" cx="${NODE_W}" cy="${NODE_H / 2}" r="6"></circle></g>`;
  }).join("");
}

function renderInspector() {
  const box = $("#inspector");
  if (!sel || sel.type !== "node") { box.className = "muted"; box.innerHTML = sel && sel.type === "edge" ? "Edge selected — press Delete to remove it." : "Select a node."; return; }
  const n = G.nodes.find((x) => x.id === sel.id);
  if (!n) return;
  box.className = "";
  if (n.kind === "dataset") {
    box.innerHTML = `<h3>${esc(n.label)}</h3><p class="muted">Source node: its output is the loaded dataset as a DataFrame.</p>${valueView(S.node_values[n.id])}`;
    return;
  }
  const hasCode = n.id in S.codes;
  const repairs = S.repairs.filter((r) => r.node === n.id);
  const plots = S.node_plots[n.id] || [];
  box.innerHTML = `
    <div class="small">id: ${esc(n.id)}</div>
    <h3>Label</h3><input id="i-label" value="${esc(n.label)}">
    <h3>Description (what you want this step to do)</h3><textarea id="i-desc" rows="2">${esc(n.description || "")}</textarea>
    ${n.id in S.requirements ? `<h3>Requirement <span class="small">(model-written, editable)</span></h3><textarea id="i-req" rows="4">${esc(S.requirements[n.id])}</textarea>` : ""}
    ${S.output_types[n.id] ? `<h3>Output type</h3>${codeBlock(S.output_types[n.id])}` : ""}
    ${S.dirty ? '<p class="small">Edits pending — click “Update code &amp; run”.</p>' : ""}
    <h3>Output value</h3>${valueView(S.node_values[n.id])}
    ${plots.length ? `<h3>Plots</h3><div class="plots">${plots.map(img).join("")}</div>` : ""}
    ${hasCode ? `<details ${S.node_values[n.id]?.status === "error" ? "open" : ""}><summary>Code</summary>${codeBlock(S.codes[n.id])}</details>` : ""}
    ${repairs.length ? `<details><summary>${repairs.length} automatic repair(s)</summary>${repairs.map((r) => `${badge(r.status)}<pre class="code err">${esc(r.error)}</pre>`).join("")}</details>` : ""}
    <p><button id="i-del" class="danger">Delete node</button></p>`;
  $("#i-label").onchange = (e) => { n.label = e.target.value; pushGraph(); };
  $("#i-desc").onchange = (e) => { n.description = e.target.value; pushGraph(); };
  if ($("#i-req")) $("#i-req").onchange = (e) => pushGraph({ [n.id]: e.target.value });
  $("#i-del").onclick = () => deleteSelected();
}

// ---------- tabs ----------
function renderTabs() {
  $("#qa").innerHTML = S.qa.slice().reverse().map((r) => `<div class="card"><div class="q">Q: ${esc(r.question)}</div>
    <p>${esc(r.answer)}</p>${r.error ? `<pre class="code err">${esc(r.error)}</pre>` : ""}
    ${r.histograms.length ? `<div class="gallery">${r.histograms.map(img).join("")}</div>` : ""}
    <details><summary>Statistics</summary><pre class="code">${esc(JSON.stringify(r.statistics, null, 2))}</pre></details>
    <details><summary>Exploration code</summary>${codeBlock(r.exploration_code)}</details></div>`).join("");

  $("#edits").innerHTML = S.edits.slice().reverse().map((r) => `<div class="card"><div class="q">${esc(r.edit_request)}</div>
    <ul class="results">${r.applied.map((a) => `<li>${badge(a.status === "applied" ? "ok" : "skipped")} <code>${esc(JSON.stringify(a.call))}</code> ${a.reason ? `<span class="small">${esc(a.reason)}</span>` : ""}</li>`).join("")}</ul></div>`).join("");

  const c = S.checks;
  if (c) {
    const resList = (res) => `<ul class="results">${res.map((r) => `<li>${badge(r.status)} ${esc(r.check)} <div class="small">${esc(r.message).slice(0, 400)}</div></li>`).join("")}</ul>`;
    const rounds = c.results;
    const last = rounds[rounds.length - 1] || [];
    const failing = last.filter((r) => r.status !== "pass").length;
    $("#checks").innerHTML = `<div class="card"><b>Your checks</b><ul>${c.checks_1.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
      <details><summary>Expanded checks and code (${c.checks_2.length})</summary>${c.checks_2.map((x, i) => `<div><b>${esc(x)}</b>${c.check_codes[i] ? codeBlock(c.check_codes[i]) : ""}</div>`).join("")}</details></div>
      ${rounds.length > 1 ? `<div class="compare"><div><h3>Before fix</h3>${resList(rounds[rounds.length - 2])}</div><div><h3>After fix (${esc(c.fixes[c.fixes.length - 1])})</h3>${resList(last)}</div></div>` : resList(last)}
      ${failing ? `<p>${failing} check(s) not passing. How should the pipeline be fixed?
        <button class="primary" data-fix="fix_code">Fix the code</button>
        <button class="primary" data-fix="fix_requirements">Fix the requirements</button></p>` : rounds.length ? "<p>All checks pass.</p>" : ""}`;
    document.querySelectorAll("[data-fix]").forEach((b) => (b.onclick = () => api("/api/checks/fix", { fix_request: b.dataset.fix })));
  } else $("#checks").innerHTML = "";

  const t = S.tests;
  $("#tests").innerHTML = t ? `<div class="card"><ul class="results">${t.test_cases_2.map((tc, i) => {
    const r = t.results[i];
    return `<li>${r ? badge(r.status) : ""} <b>${esc(tc.node)}</b>: ${esc(tc.test)}${r && r.message ? `<div class="small">${esc(r.message).slice(0, 400)}</div>` : ""}
      ${t.test_codes[i] ? `<details><summary>test code</summary>${codeBlock(t.test_codes[i])}</details>` : ""}</li>`;
  }).join("")}</ul></div>` : "";

  const allPlots = Object.values(S.node_plots).flat();
  $("#visual").innerHTML = S.visual.slice().reverse().map((r) => `<div class="card">${badge(r.verdict)} ${esc(r.visual_check)} <span class="small">(run #${r.values_version})</span></div>`).join("")
    + (allPlots.length ? `<h3>Plots being judged</h3><div class="gallery">${allPlots.map(img).join("")}</div>` : '<p class="muted">The pipeline has not produced plots yet.</p>');

  $("#repairs").innerHTML = S.repairs.length ? S.repairs.slice().reverse().map((r) => `<div class="card">${badge(r.status)} node <b>${esc(r.node)}</b>
    <pre class="code err">${esc(r.error)}</pre><div class="compare"><div><h3>Offending code</h3>${codeBlock(r.code_before)}</div><div><h3>Repaired code</h3>${codeBlock(r.code_after)}</div></div>
    <h3>Repaired output</h3>${valueView(r.repaired_output)}</div>`).join("") : '<p class="muted">No execution errors needed repair.</p>';

  $("#log").innerHTML = `<div class="compare"><div><h3>Activity</h3><ul class="results">${S.log.slice().reverse().map((l) => `<li><span class="small">${l.t}</span> <b>${esc(l.step)}</b> ${esc(l.detail)}</li>`).join("")}</ul></div>
    <div><h3>Earlier versions</h3>${S.history.slice().reverse().map((h) => `<details><summary>${esc(h.reason)} — graph v${h.versions.graph}, req v${h.versions.requirements}, code v${h.versions.codes}</summary>
      ${Object.entries(h.requirements).map(([k, v]) => `<div><b>${esc(k)}</b>: ${esc(v)}</div>`).join("")}</details>`).join("") || '<p class="muted">None yet.</p>'}</div></div>`;
}

document.querySelectorAll("#tabs button").forEach((b) => (b.onclick = () => {
  document.querySelectorAll("#tabs button").forEach((x) => x.classList.toggle("active", x === b));
  document.querySelectorAll(".tab").forEach((t) => (t.hidden = t.id !== "tab-" + b.dataset.tab));
}));

// ---------- graph interaction (P1 compose, P6 modify) ----------
const svg = $("#canvas");
function svgPoint(evt) { const r = svg.getBoundingClientRect(); return { x: evt.clientX - r.left, y: evt.clientY - r.top }; }
let drag = null;
svg.addEventListener("mousedown", (e) => {
  if (busy) return;
  const port = e.target.closest("[data-port]");
  const node = e.target.closest("[data-node]");
  const edge = e.target.closest("[data-edge]");
  const p = svgPoint(e);
  if (port) { drag = { kind: "edge", from: port.dataset.port }; e.stopPropagation(); return; }
  if (node) {
    const n = G.nodes.find((x) => x.id === node.dataset.node);
    sel = { type: "node", id: n.id };
    drag = { kind: "move", node: n, dx: p.x - n.x, dy: p.y - n.y, moved: false };
    renderGraph(); renderInspector(); return;
  }
  if (edge) { sel = { type: "edge", id: +edge.dataset.edge }; renderGraph(); renderInspector(); return; }
  sel = null; renderGraph(); renderInspector();
});
window.addEventListener("mousemove", (e) => {
  if (!drag) return;
  const p = svgPoint(e);
  if (drag.kind === "move") {
    drag.node.x = Math.max(0, p.x - drag.dx); drag.node.y = Math.max(0, p.y - drag.dy); drag.moved = true; renderGraph();
  } else {
    const a = G.nodes.find((x) => x.id === drag.from);
    const de = $("#drag-edge"); de.hidden = false;
    de.setAttribute("d", `M${a.x + NODE_W},${a.y + NODE_H / 2} L${p.x},${p.y}`);
  }
});
window.addEventListener("mouseup", (e) => {
  if (!drag) return;
  const d = drag; drag = null;
  $("#drag-edge").hidden = true;
  if (d.kind === "move" && d.moved) pushGraph();
  if (d.kind === "edge") {
    const tgt = e.target.closest && e.target.closest("[data-node]");
    if (tgt && tgt.dataset.node !== d.from && !G.edges.some((x) => x.source === d.from && x.target === tgt.dataset.node)) {
      G.edges.push({ source: d.from, target: tgt.dataset.node });
      pushGraph().then((r) => { if (r === null) applyState(S); });
    }
  }
});
svg.addEventListener("dblclick", (e) => { if (!e.target.closest("[data-node]")) addNode(svgPoint(e)); });
function slug(t) { let s = t.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40); if (!s || /^\d/.test(s)) s = "n_" + s; return s; }
function addNode(pos) {
  if (!S.dataset || busy) return;
  const label = window.prompt("Name of the analysis step (e.g. “Remove invalid prices”):");
  if (!label) return;
  const description = window.prompt("Describe what this step should do (optional):", "") || "";
  let id = slug(label), i = 2; const base = id;
  while (G.nodes.some((n) => n.id === id)) id = `${base}_${i++}`;
  const last = sel && sel.type === "node" ? G.nodes.find((n) => n.id === sel.id) : null;
  const p = pos || (last ? { x: last.x + 220, y: last.y } : { x: 120 + 40 * G.nodes.length, y: 80 + 30 * G.nodes.length });
  G.nodes.push({ id, label, description, x: p.x, y: p.y, kind: "step" });
  if (last && !pos) G.edges.push({ source: last.id, target: id });
  sel = { type: "node", id };
  pushGraph();
}
function deleteSelected() {
  if (!sel || busy) return;
  if (sel.type === "node") {
    const n = G.nodes.find((x) => x.id === sel.id);
    if (!n || n.kind === "dataset") return;
    G.nodes = G.nodes.filter((x) => x.id !== n.id);
    G.edges = G.edges.filter((x) => x.source !== n.id && x.target !== n.id);
  } else G.edges.splice(sel.id, 1);
  sel = null; pushGraph();
}
window.addEventListener("keydown", (e) => {
  if ((e.key === "Delete" || e.key === "Backspace") && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) { e.preventDefault(); deleteSelected(); }
});

// ---------- controls ----------
$("#add-node").onclick = () => addNode(null);
$("#generate").onclick = () => {
  if (Object.keys(S.codes).length && !confirm("Regenerate requirements and code for the whole graph?")) return;
  api("/api/generate");
};
$("#sync").onclick = () => api("/api/sync");
$("#rerun").onclick = () => api("/api/run");
$("#reset").onclick = () => confirm("Clear the whole session?") && api("/api/reset");
$("#load-sample").onclick = () => api("/api/sample", { name: $("#sample-select").value });
$("#upload").onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  api("/api/dataset", { name: f.name, csv: await f.text() });
};
const lines = (s) => s.split("\n").map((x) => x.trim()).filter(Boolean);
$("#ask-form").onsubmit = (e) => { e.preventDefault(); const q = $("#question").value.trim(); if (q) api("/api/ask", { question: q }).then((r) => r && ($("#question").value = "")); };
$("#edit-form").onsubmit = (e) => { e.preventDefault(); const q = $("#edit-request").value.trim(); if (q) api("/api/edit", { edit_request: q }).then((r) => r && ($("#edit-request").value = "")); };
$("#checks-form").onsubmit = (e) => { e.preventDefault(); const c = lines($("#checks-input").value); if (c.length) api("/api/checks", { checks: c }); };
$("#tests-form").onsubmit = (e) => { e.preventDefault(); const c = lines($("#tests-input").value); if (c.length) api("/api/tests", { test_cases: c }); };
$("#visual-form").onsubmit = (e) => { e.preventDefault(); const q = $("#visual-check").value.trim(); if (q) api("/api/visual", { visual_check: q }); };

(async function init() {
  const samples = await (await fetch("/api/samples")).json();
  $("#sample-select").innerHTML = samples.map((s) => `<option>${esc(s)}</option>`).join("");
  applyState(await (await fetch("/api/state")).json());
})();
