// System X client. Names follow the design: mosaic_1, slice_table_1, selected_slice_1, slice_annotations_1 …
const $ = (s) => document.querySelector(s);
const SVGNS = "http://www.w3.org/2000/svg";
const W = 800, H = 640, PAD = 40;

let state = null;            // server state (mosaic, table, annotations, scores …)
let selectedSlice = null;    // selected_slice_1
let sliceDetail = null;      // slice_images_1 + slice_heatmaps_1 (from tool_5 select / translate)
let sortKey = "error_rate", sortAsc = false;

async function api(path, opts = {}) {
  const res = await fetch(path, { headers: { "Content-Type": "application/json" }, ...opts });
  if (!res.ok) {
    let msg = res.statusText;
    try { msg = (await res.json()).detail || msg; } catch {}
    throw new Error(typeof msg === "string" ? msg : JSON.stringify(msg));
  }
  return res.json();
}

function busy(msg) {
  $("#status").textContent = msg || "";
  document.querySelectorAll("button").forEach((b) => (b.disabled = !!msg));
}

const fmtPct = (v) => `${Math.round(v * 100)}%`;
const sx = (x) => PAD + x * (W - 2 * PAD);
const sy = (y) => PAD + y * (H - 2 * PAD);
function ramp(t, a, b) { // interpolate two hex colours
  const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [c1, c2] = [p(a), p(b)];
  return `rgb(${c1.map((c, i) => Math.round(c + (c2[i] - c) * t)).join(",")})`;
}
function regionColor(slice) {
  if ($("#color-by").value === "score") {
    const v = state.scores[slice];
    if (v === null || v === undefined) return "#c9ced6";
    return v < 0.5 ? ramp(v * 2, "#2f8f5b", "#dddddd") : ramp((v - 0.5) * 2, "#dddddd", "#e07b12");
  }
  const m = state.table.find((r) => r.slice === slice);
  return ramp(Math.min(1, m.error_rate / 0.8), "#cfd8e6", "#d43d3d");
}

// ------------------------------------------------------------------ mosaic_1 (tool_5 compose → SVG)
function renderMosaic() {
  const svg = $("#mosaic");
  svg.innerHTML = "";
  const mk = (tag, attrs, parent = svg) => {
    const el = document.createElementNS(SVGNS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    parent.appendChild(el);
    return el;
  };
  const gHull = mk("g", {}), gPts = mk("g", {}), gThumb = mk("g", {});
  for (const r of state.mosaic.regions) {        // slice_regions_1
    const color = regionColor(r.slice);
    const pts = r.hull.map(([x, y]) => `${sx(x)},${sy(y)}`).join(" ");
    const hull = mk(r.hull.length >= 3 ? "polygon" : "polyline",
      { points: pts, fill: color, "fill-opacity": 0.22, stroke: color, class: "hull" + (r.slice === selectedSlice ? " selected" : "") }, gHull);
    hull.addEventListener("click", () => selectSlice(r.slice));
    mk("title", {}, hull).textContent = `slice ${r.slice}`;
  }
  for (const p of state.mosaic.points) {         // positions_1
    const c = mk("circle", { cx: sx(p.x), cy: sy(p.y), r: p.correct ? 2.6 : 3.4,
      fill: p.correct ? "#9aa3b2" : "#d43d3d", "fill-opacity": 0.85, "pointer-events": "none" }, gPts);
  }
  const showThumbs = $("#show-thumbs").checked;
  const spots = layoutThumbs(state.mosaic.regions, showThumbs ? 68 : 0);
  for (const r of state.mosaic.regions) {        // slice_summaries_1 near centroids
    const [cx, cy] = spots[r.slice];
    if (showThumbs) mk("line", { x1: sx(r.centroid[0]), y1: sy(r.centroid[1]), x2: cx, y2: cy, stroke: "#445", "stroke-width": 1 }, gThumb);
    const g = mk("g", { class: "thumb" + (r.slice === selectedSlice ? " selected" : ""), transform: `translate(${cx},${cy})` }, gThumb);
    g.addEventListener("click", () => selectSlice(r.slice));
    if (showThumbs) {
      const s = 58;
      mk("rect", { x: -s / 2 - 3, y: -s / 2 - 3, width: s + 6, height: s + 6, rx: 4, style: `stroke:${regionColor(r.slice)};stroke-width:4` }, g);
      mk("image", { href: `${r.summary}?v=${state.current}&k=${state.k}`, x: -s / 2, y: -s / 2, width: s, height: s,
        style: "image-rendering: pixelated" }, g);
      const ann = state.annotations[r.slice];
      const label = `S${r.slice}${ann ? (ann.verdict === "spurious" ? " ⚠" : ann.verdict === "core" ? " ✓" : " ?") : ""}`;
      mk("text", { x: -s / 2, y: -s / 2 - 6 }, g).textContent = label;
    } else {
      mk("text", { x: -8, y: 4 }, g).textContent = `S${r.slice}`;
    }
  }
  const legend = $("#color-legend");
  legend.innerHTML = $("#color-by").value === "score"
    ? `core 0 <span class="bar" style="background:linear-gradient(90deg,#2f8f5b,#ddd,#e07b12)"></span> 1 spurious · grey = no score yet`
    : `error 0% <span class="bar" style="background:linear-gradient(90deg,#cfd8e6,#d43d3d)"></span> ≥80%`;
}

// Place thumbnails at slice centroids, then push overlapping ones apart (simple relaxation).
function layoutThumbs(regions, size) {
  const pos = Object.fromEntries(regions.map((r) => [r.slice, [sx(r.centroid[0]), sy(r.centroid[1])]]));
  if (!size) return pos;
  const ids = Object.keys(pos);
  for (let it = 0; it < 200; it++) {
    let moved = false;
    for (let a = 0; a < ids.length; a++) for (let b = a + 1; b < ids.length; b++) {
      const [p, q] = [pos[ids[a]], pos[ids[b]]];
      const dx = q[0] - p[0], dy = q[1] - p[1];
      const ox = size + 8 - Math.abs(dx), oy = size + 20 - Math.abs(dy);
      if (ox > 0 && oy > 0) {
        moved = true;
        if (ox < oy) { const s = (dx >= 0 ? 1 : -1) * ox / 2; p[0] -= s; q[0] += s; }
        else { const s = (dy >= 0 ? 1 : -1) * oy / 2; p[1] -= s; q[1] += s; }
      }
    }
    for (const id of ids) {
      pos[id][0] = Math.min(W - size / 2 - 4, Math.max(size / 2 + 4, pos[id][0]));
      pos[id][1] = Math.min(H - size / 2 - 4, Math.max(size / 2 + 18, pos[id][1]));
    }
    if (!moved) break;
  }
  return pos;
}

// ------------------------------------------------------------------ slice_table_1
const COLS = [
  ["summary", ""], ["slice", "Slice"], ["size", "Size"], ["error_rate", "Error"], ["mean_confidence", "Conf."],
  ["majority_label", "Label"], ["majority_prediction", "Predicted"], ["score", "Spurious."], ["verdict", "Annotation"],
];
function renderTable() {
  const rows = state.table.map((r) => ({ ...r, score: state.scores[r.slice], verdict: state.annotations[r.slice]?.verdict || "" }));
  rows.sort((a, b) => {
    const [x, y] = [a[sortKey] ?? -1, b[sortKey] ?? -1];
    return (x > y ? 1 : x < y ? -1 : 0) * (sortAsc ? 1 : -1);
  });
  const t = $("#slice-table");
  t.innerHTML = `<thead><tr>${COLS.map(([k, l]) => `<th data-k="${k}" class="${k === sortKey ? "sorted" + (sortAsc ? " asc" : "") : ""}">${l}</th>`).join("")}</tr></thead>`;
  const tb = document.createElement("tbody");
  for (const r of rows) {
    const tr = document.createElement("tr");
    if (r.slice === selectedSlice) tr.className = "selected";
    const ann = state.annotations[r.slice];
    tr.innerHTML = `
      <td><img src="${r.summary}?v=${state.current}&k=${state.k}" alt=""></td>
      <td>S${r.slice}</td><td>${r.size}</td>
      <td class="bar-cell"><div class="fill" style="width:${r.error_rate * 100}%"></div><span>${fmtPct(r.error_rate)}</span></td>
      <td>${fmtPct(r.mean_confidence)}</td><td>${r.majority_label}</td><td>${r.majority_prediction}</td>
      <td>${r.score === null || r.score === undefined ? "–" : r.score.toFixed(2)}</td>
      <td>${ann ? `<span class="tag ${ann.verdict}">${ann.verdict}</span> ${escapeHtml(ann.concept || "")}` : ""}</td>`;
    tr.addEventListener("click", () => selectSlice(r.slice));
    tb.appendChild(tr);
  }
  t.appendChild(tb);
  t.querySelectorAll("th").forEach((th) => th.addEventListener("click", () => {
    const k = th.dataset.k;
    if (k === "summary") return;
    if (sortKey === k) sortAsc = !sortAsc; else { sortKey = k; sortAsc = false; }
    renderTable();
  }));
  $("#overall").textContent = `classifier_${state.current}: ${fmtPct(state.overall_accuracy)} accuracy on ${state.mosaic.points.length} images`;
}

function escapeHtml(s) { return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

// ------------------------------------------------------------------ process 3: human select → tool_5 select/translate
async function selectSlice(s) {
  selectedSlice = s;
  renderMosaic(); renderTable();
  sliceDetail = await api(`/api/slices/${s}`);
  renderInspector();
}

function renderInspector() {
  const d = sliceDetail;
  if (!d) return;
  const m = d.metrics;
  $("#inspector-title").textContent =
    `Slice S${d.slice} · ${m.size} images · ${fmtPct(m.error_rate)} errors · mostly ${m.majority_label} → predicted ${m.majority_prediction}`;
  const view = document.querySelector("input[name=view]:checked").value;
  const g = $("#gallery");
  g.innerHTML = "";
  for (const it of d.items) {
    const card = document.createElement("div");
    card.className = "card" + (it.correct ? "" : " wrong") + (view === "both" ? "" : " single");
    const imgs = [];
    if (view !== "heatmap") imgs.push(`<img loading="lazy" src="/api/image/${it.i}.png" alt="">`);
    if (view !== "image") imgs.push(`<img loading="lazy" src="/api/heatmap/${it.i}.png?v=${state.current}&k=${state.k}" alt="">`);
    card.innerHTML = `<div class="imgs">${imgs.join("")}</div>
      <div>${it.label} → <b style="color:${it.correct ? "inherit" : "#d43d3d"}">${it.prediction}</b> ${fmtPct(it.confidence)}</div>`;
    card.title = `image #${it.i}`;
    g.appendChild(card);
  }
  // process 4 form, prefilled with the current slice_annotations_1 record (human modify)
  const f = $("#annotation");
  f.classList.remove("hidden");
  const ann = state.annotations[d.slice];
  f.querySelectorAll("input[name=verdict]").forEach((r) => (r.checked = ann ? r.value === ann.verdict : false));
  f.concept.value = ann?.concept || "";
  f.note.value = ann?.note || "";
  $("#remove-annotation").classList.toggle("hidden", !ann);
  f.querySelector("button[type=submit]").textContent = ann ? "Update annotation" : "Save annotation";
  $("#annotation-meta").textContent = ann ? `revision ${ann.revision} · ${state.annotation_rounds} annotation edits this analysis` : "not annotated yet";
  renderScore();
}

function renderScore() {
  if (selectedSlice === null) return;
  const v = state.scores[selectedSlice];
  const ann = state.annotations[selectedSlice];
  const box = $("#score-box");
  if (v === null || v === undefined) {
    box.innerHTML = `<b>Spuriousness score:</b> – <div class="muted">Annotate any slice as core or spurious to propagate scores across the mosaic.</div>`;
    return;
  }
  const src = ann && ann.verdict !== "unsure" ? "from your annotation" : "propagated from nearby annotated slices";
  box.innerHTML = `<b>Spuriousness score: ${v.toFixed(2)}</b> <span class="muted">(${src})</span>
    <div class="score-meter"><i style="left:calc(${v * 100}% - 1px)"></i></div>`;
}

// ------------------------------------------------------------------ process 4: human assign / modify → tool_6 evaluate
$("#annotation").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target;
  const verdict = f.querySelector("input[name=verdict]:checked")?.value;
  if (!verdict) { alert("Choose core, spurious or unsure."); return; }
  busy("saving annotation…");
  try {
    state = await api("/api/annotations", { method: "POST",
      body: JSON.stringify({ slice: selectedSlice, verdict, concept: f.concept.value, note: f.note.value }) });
    renderAll();
  } catch (err) { alert(err.message); } finally { busy(""); }
});
$("#remove-annotation").addEventListener("click", async () => {
  busy("removing…");
  try { state = await api(`/api/annotations/${selectedSlice}`, { method: "DELETE" }); renderAll(); }
  catch (err) { alert(err.message); } finally { busy(""); }
});

// ------------------------------------------------------------------ process 5: tool_7 select → modify → train
function previewTargets() {
  if (!state) return;
  const th = +$("#threshold").value;
  const t = Object.entries(state.scores)
    .filter(([s, v]) => state.annotations[s]?.verdict === "spurious" || (v !== null && v >= th))
    .map(([s]) => +s).sort((a, b) => a - b);
  const n = state.table.filter((r) => t.includes(r.slice)).reduce((a, r) => a + r.size, 0);
  $("#targets-preview").textContent = t.length
    ? `Target slices: ${t.map((s) => "S" + s).join(", ")} (${n} images will be corrupted)`
    : "No target slices yet — annotate a slice as spurious.";
  $("#mitigate").disabled = !t.length;
}
$("#threshold").addEventListener("input", (e) => { $("#threshold-out").textContent = (+e.target.value).toFixed(2); previewTargets(); });
$("#quantile").addEventListener("input", (e) => { $("#quantile-out").textContent = `${Math.round((1 - e.target.value) * 100)}%`; });
$("#mitigate").addEventListener("click", async () => {
  busy("corrupting target slices and retraining…");
  try {
    state = await api("/api/mitigate", { method: "POST", body: JSON.stringify({
      threshold: +$("#threshold").value, quantile: +$("#quantile").value, epochs: +$("#epochs").value }) });
    renderAll();
  } catch (err) { alert(err.message); } finally { busy(""); previewTargets(); }
});

function renderMitigation() {
  const m = state.mitigation;
  const el = $("#mitigation-result");
  if (!m) { el.innerHTML = `<p class="muted">The trained classifier will appear here as a new version.</p>`; return; }
  const log = m.log.map((r) => `<tr><td>${r.epoch}</td><td>${r.loss.toFixed(3)}</td><td>${fmtPct(r.accuracy)}</td></tr>`).join("");
  el.innerHTML = `
    <p><b>classifier_${m.new_version}</b> fine-tuned from classifier_${m.from_version} ·
      targets ${m.targets.map((s) => "S" + s).join(", ")} · ${m.n_corrupted} corrupted images</p>
    <div class="strip">${m.corrupted.slice(0, 24).map((i) => `<img src="/api/corrupted/${i}.png?v=${m.new_version}" title="#${i}">`).join("")}</div>
    <table><thead><tr><th>Epoch</th><th>Loss</th><th>Train acc.</th></tr></thead><tbody>${log}</tbody></table>
    <p><button id="analyze-new">Analyze classifier_${m.new_version}</button></p>`;
  $("#analyze-new").addEventListener("click", () => analyze(m.new_version));
}

// ------------------------------------------------------------------ processes 1–2 trigger
async function analyze(version) {
  busy(`running processes 1–2 for classifier_${version}…`);
  try {
    state = await api("/api/analyze", { method: "POST", body: JSON.stringify({ version, k: +$("#k").value }) });
    selectedSlice = null; sliceDetail = null;
    $("#gallery").innerHTML = ""; $("#annotation").classList.add("hidden");
    $("#inspector-title").textContent = "Select a slice on the mosaic or in the table";
    renderAll();
  } catch (err) { alert(err.message); } finally { busy(""); previewTargets(); }
}
$("#analyze").addEventListener("click", () => analyze(+$("#version").value));

function renderVersions() {
  const sel = $("#version");
  sel.innerHTML = state.versions.map((v) => `<option value="${v}" ${v === state.current ? "selected" : ""}>classifier_${v}${state.analyzed.includes(v) ? "" : " (not analyzed)"}</option>`).join("");
  $("#k").value = state.k;
}

function renderAll() {
  renderVersions(); renderMosaic(); renderTable(); renderMitigation(); previewTargets();
  if (selectedSlice !== null && sliceDetail) renderInspector();
}

$("#color-by").addEventListener("change", renderMosaic);
$("#show-thumbs").addEventListener("change", renderMosaic);
document.querySelectorAll("input[name=view]").forEach((r) => r.addEventListener("change", renderInspector));

(async () => {
  busy("loading…");
  try { state = await api("/api/state"); renderAll(); } catch (err) { $("#status").textContent = err.message; }
  busy("");
  previewTargets();
})();
