// tool_5: the interactive visual analytics interface.
// Names follow the design: mosaic, slice_table, selected_slice, slice_images, slice_heatmaps,
// slice_annotations, spuriousness_scores, target_slices.
"use strict";

const $ = (s) => document.querySelector(s);
const SVGNS = "http://www.w3.org/2000/svg";
const PALETTE = ["#4e79a7", "#f28e2b", "#59a14f", "#e15759", "#76b7b2", "#edc948", "#b07aa1", "#ff9da7",
  "#9c755f", "#bab0ac", "#1f77b4", "#2ca02c", "#d62728", "#9467bd", "#8c564b", "#17becf"];
const ANN_SHORT = { core: "C", spurious: "S", mislabeled: "M" };

const state = {
  version: null,          // classifier version being analysed
  overview: null,         // mosaic + slice_table + points + annotations + spuriousness
  selectedSlice: null,    // selected_slice
  sliceItems: [],         // slice_images (+ masks, served as heatmaps)
  sort: { key: "accuracy", asc: true },
  busy: false,
};

async function api(path, opts = {}) {
  const r = await fetch(path, { headers: { "Content-Type": "application/json" }, ...opts });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || r.statusText);
  return r.json();
}
const post = (path, body) => api(path, { method: "POST", body: JSON.stringify(body) });

function spurColor(p) {
  if (p == null) return "#999";
  // core (blue) -> neutral grey -> spurious (red)
  const a = [43, 140, 190], m = [215, 215, 215], b = [215, 48, 31];
  const [c0, c1, t] = p < 0.5 ? [a, m, p * 2] : [m, b, (p - 0.5) * 2];
  return `rgb(${c0.map((v, i) => Math.round(v + (c1[i] - v) * t)).join(",")})`;
}
const pct = (v) => (v * 100).toFixed(1) + "%";

// ---------------- status polling ----------------
async function pollStatus() {
  try {
    const s = await api("/api/status");
    const el = $("#status");
    el.className = "status" + (s.busy ? " busy" : "") + (s.error ? " error" : "");
    el.textContent = s.busy ? s.step : s.error ? s.error : s.versions.length ? "ready" : "starting…";
    $("#log").textContent = s.log.join("\n");
    const wasBusy = state.busy;
    state.busy = s.busy;
    $("#run-mitigation").disabled = s.busy || $("#run-mitigation").dataset.ok !== "1";
    $("#reslice").disabled = s.busy;
    const known = [...$("#version").options].map((o) => +o.value);
    if (s.versions.length !== known.length || (wasBusy && !s.busy)) {
      $("#version").innerHTML = s.versions.map((v) => `<option value="${v}">classifier_${v}</option>`).join("");
      const keep = s.versions.length === known.length && s.versions.includes(state.version);
      if (s.versions.length) await loadVersion(keep ? state.version : s.latest);
      await renderVersions();
      if (wasBusy && !s.busy && !s.error && $("#mit-preview").textContent.startsWith("Retraining"))
        $("#mit-preview").textContent = `Done: classifier_${s.latest} trained and analysed. Compare it with earlier versions below.`;
    }
  } catch (e) {
    $("#status").textContent = "server unreachable";
  }
  setTimeout(pollStatus, state.busy || !state.version ? 1000 : 4000);
}

// ---------------- load an analysis ----------------
async function loadVersion(v) {
  state.version = v;
  $("#version").value = v;
  state.overview = await api(`/api/overview?version=${v}`);
  const o = state.overview;
  $("#k").value = o.slice_table.length;
  const t = o.trained_on || {};
  $("#provenance").textContent = `trained on ${t.data || "?"} · test accuracy ${pct(o.test_report.accuracy)}`;
  if (state.selectedSlice != null && !o.slice_table.some((r) => r.slice === state.selectedSlice)) state.selectedSlice = null;
  renderAll();
  if (state.selectedSlice != null) selectSlice(state.selectedSlice);
  else showInspector(false);
}

function renderAll() {
  renderMosaic();
  renderSliceTable();
}

// ---------------- mosaic_1 ----------------
function renderMosaic() {
  const o = state.overview;
  const svg = $("#mosaic");
  svg.innerHTML = "";
  const W = svg.clientWidth, H = svg.clientHeight, pad = 40;
  const sx = (x) => pad + x * (W - 2 * pad), sy = (y) => pad + y * (H - 2 * pad);
  const mode = $("#point-color").value;
  const spur = o.spuriousness;

  const gHull = el("g"), gPts = el("g"), gTiles = el("g");
  svg.append(gHull, gPts, gTiles);

  for (const m of o.mosaic) {   // slice_regions
    const p = el("polygon", {
      points: m.hull.map(([x, y]) => `${sx(x)},${sy(y)}`).join(" "),
      class: "hull" + (m.slice === state.selectedSlice ? " selected" : ""),
      fill: spurColor(spur[m.slice]), stroke: spurColor(spur[m.slice]),
    });
    p.addEventListener("click", () => selectSlice(m.slice));
    hover(p, m.slice);
    gHull.append(p);
  }
  const P = o.points;
  for (let i = 0; i < P.x.length; i++) {
    let fill;
    if (mode === "slice") fill = PALETTE[P.slice[i] % PALETTE.length];
    else if (mode === "label") fill = PALETTE[P.label[i] % PALETTE.length];
    else fill = P.label[i] === P.prediction[i] ? "#9aa6bd" : "#d7301f";
    gPts.append(el("circle", { cx: sx(P.x[i]), cy: sy(P.y[i]), r: mode === "correct" && P.label[i] !== P.prediction[i] ? 2.4 : 1.6, fill, "fill-opacity": 0.55 }));
  }
  if (!$("#show-tiles").checked) return;

  // place summary tiles at slice centroids, then relax overlaps (leader line back to centroid)
  const S = 58;
  const tiles = o.mosaic.map((m) => ({ m, cx: sx(m.centroid[0]), cy: sy(m.centroid[1]), x: sx(m.centroid[0]), y: sy(m.centroid[1]) }));
  for (let it = 0; it < 120; it++) {
    for (let a = 0; a < tiles.length; a++) for (let b = a + 1; b < tiles.length; b++) {
      const A = tiles[a], B = tiles[b];
      const dx = B.x - A.x, dy = B.y - A.y;
      const ox = S + 6 - Math.abs(dx), oy = S + 6 - Math.abs(dy);
      if (ox > 0 && oy > 0) {
        if (ox < oy) { const s = Math.sign(dx || 1) * ox / 2; A.x -= s; B.x += s; }
        else { const s = Math.sign(dy || 1) * oy / 2; A.y -= s; B.y += s; }
      }
    }
    for (const t of tiles) { t.x = Math.min(W - S / 2 - 2, Math.max(S / 2 + 2, t.x)); t.y = Math.min(H - S / 2 - 2, Math.max(S / 2 + 2, t.y)); }
  }
  for (const t of tiles) {
    const s = t.m.slice;
    const ann = o.annotations[s];
    const g = el("g", { class: "tile" + (s === state.selectedSlice ? " selected" : ""), transform: `translate(${t.x - S / 2},${t.y - S / 2})` });
    gTiles.append(el("line", { x1: t.cx, y1: t.cy, x2: t.x, y2: t.y, stroke: "#555", "stroke-width": 0.8, "stroke-dasharray": "2,2" }));
    gTiles.append(el("circle", { cx: t.cx, cy: t.cy, r: 2.5, fill: "#333" }));
    g.append(el("image", { href: t.m.summary, width: S, height: S, preserveAspectRatio: "none" }));
    g.append(el("rect", { class: "frame", x: 0, y: 0, width: S, height: S, stroke: spurColor(spur[s]) }));
    const sid = el("text", { class: "sid", x: 3, y: S - 4 }); sid.textContent = `#${s}`; g.append(sid);
    if (ann) {
      const b = el("g", { class: "badge", transform: `translate(${S - 14},0)` });
      b.append(el("rect", { width: 14, height: 14, rx: 3, fill: ann.label === "core" ? "#2b8cbe" : ann.label === "spurious" ? "#d7301f" : "#8856a7" }));
      const tx = el("text", { x: 4, y: 11 }); tx.textContent = ANN_SHORT[ann.label]; b.append(tx);
      g.append(b);
    }
    g.addEventListener("click", () => selectSlice(s));
    hover(g, s);
    gTiles.append(g);
  }
}

function el(tag, attrs = {}) {
  const e = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
}

function hover(node, s) {
  const tip = $("#tooltip");
  node.addEventListener("mousemove", (ev) => {
    const r = state.overview.slice_table.find((x) => x.slice === s);
    const ann = state.overview.annotations[s];
    tip.hidden = false;
    tip.innerHTML = `<b>Slice #${s}</b> · ${r.size} images<br>accuracy ${pct(r.accuracy)} · conf ${r.mean_confidence.toFixed(2)}<br>
      labels: ${Object.entries(r.label_distribution).map(([k, v]) => `${k} ${v}`).join(", ")}<br>
      mostly predicted: ${r.majority_prediction}<br>spuriousness ${state.overview.spuriousness[s].toFixed(2)}${ann ? ` · annotated <b>${ann.label}</b>` : ""}`;
    const box = $("#mosaic-wrap").getBoundingClientRect();
    tip.style.left = Math.min(ev.clientX - box.left + 12, box.width - 270) + "px";
    tip.style.top = ev.clientY - box.top + 12 + "px";
  });
  node.addEventListener("mouseleave", () => (tip.hidden = true));
}

// ---------------- slice_table_1 ----------------
const COLS = [
  { key: "slice", label: "Slice", cls: "l", fmt: (r) => `#${r.slice}` },
  { key: "size", label: "Size", fmt: (r) => r.size },
  { key: "accuracy", label: "Accuracy", fmt: (r) => `<span class="bar" style="width:${r.accuracy * 40}px"></span>${pct(r.accuracy)}` },
  { key: "errors", label: "Errors", fmt: (r) => r.errors },
  { key: "mean_confidence", label: "Conf.", fmt: (r) => r.mean_confidence.toFixed(2) },
  { key: "majority_label", label: "Label", cls: "l", fmt: (r) => r.majority_label },
  { key: "label_purity", label: "Purity", fmt: (r) => pct(r.label_purity) },
  { key: "majority_prediction", label: "Predicted", cls: "l", fmt: (r) => r.majority_prediction },
  { key: "spuriousness", label: "Spurious p", fmt: (r) => `<span class="spur-cell" style="background:${spurColor(r.spuriousness)}">${r.spuriousness.toFixed(2)}</span>` },
  { key: "annotation", label: "Annotation", cls: "l", fmt: (r) => r.annotation ? `<span class="ann ${r.annotation}">${r.annotation}</span>` : "" },
];

function renderSliceTable() {
  const o = state.overview;
  const rows = o.slice_table.map((r) => ({ ...r, spuriousness: o.spuriousness[r.slice], annotation: o.annotations[r.slice]?.label || "" }));
  const { key, asc } = state.sort;
  rows.sort((a, b) => (a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0) * (asc ? 1 : -1));
  $("#slice-table thead").innerHTML = "<tr>" + COLS.map((c) =>
    `<th data-key="${c.key}" class="${c.cls || ""} ${c.key === key ? "sorted" + (asc ? " asc" : "") : ""}">${c.label}</th>`).join("") + "</tr>";
  $("#slice-table tbody").innerHTML = rows.map((r) =>
    `<tr data-slice="${r.slice}" class="${r.slice === state.selectedSlice ? "selected" : ""}">` +
    COLS.map((c) => `<td class="${c.cls || ""}">${c.fmt(r)}</td>`).join("") + "</tr>").join("");
}

$("#slice-table").addEventListener("click", (ev) => {
  const th = ev.target.closest("th");
  if (th) {
    const k = th.dataset.key;
    state.sort = { key: k, asc: state.sort.key === k ? !state.sort.asc : true };
    return renderSliceTable();
  }
  const tr = ev.target.closest("tr[data-slice]");
  if (tr) selectSlice(+tr.dataset.slice);
});

// ---------------- process 3: [human select] -> [tool_5 select] -> [tool_5 translate] ----------------
async function selectSlice(s) {
  state.selectedSlice = s;
  renderAll();
  showInspector(true);
  const o = state.overview;
  const r = o.slice_table.find((x) => x.slice === s);
  $("#inspector-title").textContent = `Slice #${s} — ${r.size} images`;
  $("#slice-summary").src = o.mosaic.find((m) => m.slice === s).summary;
  $("#slice-stats").innerHTML = `
    <div>accuracy <b>${pct(r.accuracy)}</b> (${r.errors} errors)</div>
    <div>mean confidence <b>${r.mean_confidence.toFixed(2)}</b></div>
    <div>labels: ${Object.entries(r.label_distribution).map(([k, v]) => `${k} ${v}`).join(", ")}</div>
    <div>mostly predicted <b>${r.majority_prediction}</b></div>
    <div>spuriousness <span class="spur-cell" style="background:${spurColor(o.spuriousness[s])}">${o.spuriousness[s].toFixed(2)}</span>
      <span class="muted">${o.annotations[s] ? "(set by annotation)" : "(propagated estimate)"}</span></div>`;
  fillAnnotationForm();
  const data = await api(`/api/slices/${s}?version=${state.version}`);
  if (state.selectedSlice !== s) return;
  state.sliceItems = data.items;
  renderSliceImages();
}

function showInspector(on) {
  $("#inspector-empty").hidden = on;
  $("#inspector-body").hidden = !on;
  if (!on) $("#inspector-title").textContent = "Slice inspector";
}

function renderSliceImages() {
  const mode = $("#img-mode").value;
  const v = state.version;
  const items = $("#only-wrong").checked ? state.sliceItems.filter((x) => !x.correct) : state.sliceItems;
  const grid = $("#slice-images");
  grid.className = "grid" + (mode === "both" ? " both" : "");
  const shown = items.slice(0, 240);
  grid.innerHTML = shown.map((it) => {
    const raw = `/api/images/${it.index}.png`;
    const heat = `/api/images/${it.index}.png?heatmap=1&version=${v}`;
    const img = mode === "raw" ? `<img loading="lazy" src="${raw}">` : mode === "heatmap" ? `<img loading="lazy" src="${heat}">`
      : `<div class="pair"><img loading="lazy" src="${raw}"><img loading="lazy" src="${heat}"></div>`;
    return `<div class="thumb ${it.correct ? "" : "wrong"}" title="image ${it.index}">${img}
      <div>${it.label}${it.correct ? "" : ` → <b>${it.prediction}</b>`} · ${it.confidence.toFixed(2)}</div></div>`;
  }).join("") + (items.length > shown.length ? `<div class="muted">… ${items.length - shown.length} more</div>` : "");
}
$("#img-mode").addEventListener("change", renderSliceImages);
$("#only-wrong").addEventListener("change", renderSliceImages);

// ---------------- process 4: [human assign] / [human modify] -> [tool_6 evaluate] ----------------
function fillAnnotationForm() {
  const ann = state.overview.annotations[state.selectedSlice];
  document.querySelectorAll("input[name=ann]").forEach((i) => (i.checked = ann?.label === i.value));
  $("#ann-note").value = ann?.note || "";
  $("#ann-state").textContent = ann ? `saved ${ann.updated}` : "not annotated";
}

async function saveAnnotation(label) {
  const s = state.selectedSlice;
  const note = $("#ann-note").value;
  $("#ann-state").textContent = "propagating…";
  try {
    const res = await post("/api/annotations", { version: state.version, slice: s, label, note });
    state.overview.annotations = res.annotations;
    state.overview.spuriousness = res.spuriousness;   // spuriousness_scores_1 refreshed
    renderAll();
    selectSlice(s);
    $("#run-mitigation").dataset.ok = "0";
    $("#run-mitigation").disabled = true;
    $("#mit-preview").innerHTML = `<span class="muted">Annotations changed — preview targets again before retraining.</span>`;
    renderVersions();
  } catch (e) {
    $("#ann-state").textContent = "error: " + e.message;
  }
}
$("#annotation-form").addEventListener("submit", (ev) => {
  ev.preventDefault();
  const v = document.querySelector("input[name=ann]:checked")?.value;
  if (!v) { $("#ann-state").textContent = "choose core, spurious or mislabeled"; return; }
  saveAnnotation(v);
});
$("#ann-clear").addEventListener("click", () => saveAnnotation(null));

// ---------------- process 5: mitigation ----------------
$("#thr").addEventListener("input", () => { $("#thr-v").textContent = (+$("#thr").value).toFixed(2); invalidatePreview(); });
$("#mthr").addEventListener("input", () => { $("#mthr-v").textContent = (+$("#mthr").value).toFixed(2); invalidatePreview(); });
function invalidatePreview() { $("#run-mitigation").dataset.ok = "0"; $("#run-mitigation").disabled = true; }

$("#preview").addEventListener("click", async () => {
  const thr = +$("#thr").value, mthr = +$("#mthr").value;
  const p = await post("/api/mitigate/preview", { version: state.version, threshold: thr });
  const box = $("#mit-preview");
  if (!p.target_slices.length) {
    box.innerHTML = "No slice reaches this spuriousness threshold. Annotate spurious slices or lower the threshold.";
    invalidatePreview();
    return;
  }
  box.innerHTML = `<div>target_slices: ${p.target_slices.map((s) => `<a href="#" data-s="${s}">#${s}</a>`).join(", ")} — <b>${p.n_images}</b> images will have their high-attribution region covered with noise, then classifier_${Math.max(...[...$("#version").options].map((o) => +o.value)) + 1} is trained from scratch.</div>
    <div class="muted">Sample (original / attribution / corrupted):</div>
    <div class="grid">${p.sample.slice(0, 6).map((i) => `<div class="thumb"><img src="/api/images/${i}.png"><img src="/api/images/${i}.png?heatmap=1&version=${state.version}"><img src="/api/images/${i}.png?preview_mask=${mthr}&version=${state.version}"></div>`).join("")}</div>`;
  box.querySelectorAll("a[data-s]").forEach((a) => a.addEventListener("click", (ev) => { ev.preventDefault(); selectSlice(+a.dataset.s); }));
  $("#run-mitigation").dataset.ok = "1";
  $("#run-mitigation").disabled = state.busy;
});

$("#run-mitigation").addEventListener("click", async () => {
  try {
    await post("/api/mitigate", { version: state.version, threshold: +$("#thr").value, mask_threshold: +$("#mthr").value });
    state.busy = true;
    invalidatePreview();
    $("#mit-preview").textContent = "Retraining… the new classifier is analysed again (validation pass) when done.";
  } catch (e) {
    $("#mit-preview").textContent = "error: " + e.message;
  }
});

async function renderVersions() {
  const vs = await api("/api/versions");
  const groups = vs[0]?.test_report.groups.map((g) => g.group) || [];
  $("#versions thead").innerHTML = `<tr><th class="l">Classifier</th><th class="l">Trained on</th><th>Test acc.</th>${groups.map((g) => `<th title="${g}">${g}</th>`).join("")}<th>Annot.</th></tr>`;
  $("#versions tbody").innerHTML = vs.map((v) => `<tr data-v="${v.version}" style="cursor:pointer;${v.version === state.version ? "background:#dfe9fb" : ""}">
    <td class="l">classifier_${v.version}</td><td class="l">${v.trained_on.data || ""}${v.trained_on.target_slices ? ` (slices ${v.trained_on.target_slices.join(",")} of v${v.trained_on.from_version})` : ""}</td>
    <td>${pct(v.test_report.accuracy)}</td>${v.test_report.groups.map((g) => `<td>${g.accuracy == null ? "–" : pct(g.accuracy)}</td>`).join("")}<td>${v.n_annotations}</td></tr>`).join("");
  document.querySelectorAll("#versions tr[data-v]").forEach((tr) => tr.addEventListener("click", () => loadVersion(+tr.dataset.v).then(renderVersions)));
}

// ---------------- misc controls ----------------
$("#version").addEventListener("change", () => loadVersion(+$("#version").value).then(renderVersions));
$("#point-color").addEventListener("change", renderMosaic);
$("#show-tiles").addEventListener("change", renderMosaic);
$("#reslice").addEventListener("click", async () => {
  try { await post("/api/reslice", { version: state.version, k: +$("#k").value }); state.busy = true; }
  catch (e) { $("#status").textContent = e.message; }
});
window.addEventListener("resize", () => state.overview && renderMosaic());

pollStatus();
