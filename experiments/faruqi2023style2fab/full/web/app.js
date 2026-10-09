// System X frontend. Names follow the design's identifiers and operations.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const $ = (s) => document.querySelector(s);
const FUNC = new THREE.Color("#2f6fdf"), AES = new THREE.Color("#e8912d"), SEL = new THREE.Color("#e2365b");
const PALETTE = ["#4e79a7", "#f28e2b", "#59a14f", "#e15759", "#76b7b2", "#edc948", "#b07aa1", "#ff9da7",
  "#9c755f", "#bab0ac", "#86bcb6", "#d37295", "#8cd17d", "#499894", "#f1ce63", "#a0cbe8"];

// ---------------- application state (design representations) ----------------
const state = {
  sid: null,
  mesh_1: null,            // {filename, vertices, faces}
  mesh_2: null,            // {positions, faces, ...}
  segment_count: null,     // segment_count_1 / _2 (instruction numeric)
  segments: null,          // {face_segments, segments[]}
  matches: null,           // matches_n (record*)
  functionality_labels: {},// segment -> {label, auto, confidence, score, reasons}
  labelsId: null,          // "functionality_labels_1" | "functionality_labels_2" | "resegmented_labels_n"
  edited: false,
  selected: null,
  rounds: [],              // stylization results: mesh_3 per round
  currentRound: null,
  colorMode: "labels",
  upAxis: "y",
  busy: false,
};

// ---------------- API ----------------
async function api(path, body) {
  const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sid: state.sid, ...body }) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}
function setStatus(msg, err = false) { const s = $("#status"); s.textContent = msg; s.classList.toggle("err", err); }

// ---------------- 3D viewers ----------------
function makeViewer(container, { split = false } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(window.devicePixelRatio);
  container.innerHTML = "";
  container.appendChild(renderer.domElement);
  const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 100);
  camera.position.set(1.4, 1.1, 1.6);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 0.3, 0);
  controls.enableDamping = true;
  const mkScene = () => {
    const sc = new THREE.Scene();
    sc.add(new THREE.HemisphereLight(0xffffff, 0x8890a0, 1.6));
    const d = new THREE.DirectionalLight(0xffffff, 1.6); d.position.set(2, 3, 2); sc.add(d);
    const d2 = new THREE.DirectionalLight(0xffffff, 0.5); d2.position.set(-2, 1, -2); sc.add(d2);
    const grid = new THREE.GridHelper(1.6, 16, 0xb8bec9, 0xd5d9e0); sc.add(grid);
    return sc;
  };
  const scenes = split ? [mkScene(), mkScene()] : [mkScene()];
  const v = { renderer, camera, controls, scenes, container, meshes: [] };
  const resize = () => {
    const w = container.clientWidth, h = container.clientHeight;
    renderer.setSize(w, h);
    camera.aspect = (split ? w / 2 : w) / h;
    camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(container);
  resize();
  v.render = () => {
    const w = container.clientWidth, h = container.clientHeight;
    if (!split) { renderer.render(scenes[0], camera); return; }
    renderer.setScissorTest(true);
    [0, 1].forEach((i) => {
      renderer.setViewport(i * w / 2, 0, w / 2, h);
      renderer.setScissor(i * w / 2, 0, w / 2, h);
      renderer.render(scenes[i], camera);
    });
    renderer.setScissorTest(false);
  };
  (function loop() { controls.update(); v.render(); requestAnimationFrame(loop); })();
  v.setMesh = (i, obj) => {
    if (v.meshes[i]) { scenes[i].remove(v.meshes[i]); v.meshes[i].geometry.dispose(); }
    v.meshes[i] = obj; scenes[i].add(obj);
  };
  v.frame = (geom) => {
    geom.computeBoundingBox();
    const b = geom.boundingBox, c = new THREE.Vector3(); b.getCenter(c);
    const size = b.getSize(new THREE.Vector3()).length();
    controls.target.copy(c);
    camera.position.copy(c).add(new THREE.Vector3(0.9, 0.6, 1.1).multiplyScalar(size * (split ? 1.05 : 1.4)));
  };
  return v;
}

// Non-indexed geometry: one colour per face, faceIndex from raycasting == triangle index.
function faceGeometry(m) {
  const P = m.positions, F = m.faces, n = F.length / 3;
  const pos = new Float32Array(n * 9);
  for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) {
    const vi = F[t * 3 + k];
    pos.set([P[vi * 3], P[vi * 3 + 1], P[vi * 3 + 2]], t * 9 + k * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(n * 9).fill(0.78), 3));
  g.computeVertexNormals();
  return g;
}
// Indexed geometry with smooth normals and optional per-vertex colours (for comparison views).
function smoothGeometry(m) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(m.positions), 3));
  g.setIndex(m.faces);
  if (m.colors) g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(m.colors), 3));
  g.computeVertexNormals();
  return g;
}

let mainViewer = null, compViewer = null, mainGeom = null;

function paintMain() {
  if (!mainGeom || !state.segments) return;
  const fs = state.segments.face_segments, col = mainGeom.attributes.color;
  const shade = (s) => 0.82 + 0.18 * ((s * 37) % 5) / 4; // small per-segment lightness variation
  const c = new THREE.Color();
  for (let t = 0; t < fs.length; t++) {
    const s = fs[t];
    if (s === state.selected) c.copy(SEL);
    else if (state.colorMode === "segments") c.set(PALETTE[s % PALETTE.length]);
    else {
      const lab = state.functionality_labels[s]?.label;
      c.copy(lab === "functional" ? FUNC : lab === "aesthetic" ? AES : new THREE.Color(0.75, 0.75, 0.75)).multiplyScalar(shade(s));
    }
    for (let k = 0; k < 3; k++) col.setXYZ(t * 3 + k, c.r, c.g, c.b);
  }
  col.needsUpdate = true;
}

function showMesh2() {
  if (!mainViewer) mainViewer = makeViewer($("#viewer"));
  mainGeom = faceGeometry(state.mesh_2);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.75, metalness: 0.0, side: THREE.DoubleSide });
  mainViewer.setMesh(0, new THREE.Mesh(mainGeom, mat));
  mainViewer.frame(mainGeom);
  // picking: click selects segment
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  let down = null;
  const el = mainViewer.renderer.domElement;
  el.onpointerdown = (e) => { down = [e.clientX, e.clientY]; };
  el.onpointerup = (e) => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4 || !state.segments) return;
    const r = el.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, mainViewer.camera);
    const hit = ray.intersectObject(mainViewer.meshes[0])[0];
    selectSegment(hit ? state.segments.face_segments[hit.faceIndex] : null);
  };
}

// ---------------- process 1 ----------------
async function loadMesh(payload) {
  try {
    setStatus("Reading OBJ…");
    const r = await fetch("/api/load", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...payload, up_axis: state.upAxis }) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error);
    Object.assign(state, { sid: j.sid, mesh_1: j.mesh_1, mesh_2: null, segments: null, matches: null,
      functionality_labels: {}, rounds: [], currentRound: null, selected: null, edited: false });
    $("#meshInfo").textContent = `mesh_1: ${j.mesh_1.filename} · ${j.mesh_1.vertices} vertices · ${j.mesh_1.faces} faces · ` +
      `${j.labeled_examples.count} labeled examples (${j.labeled_examples.segments} segments) ready`;
    $("#startBtn").disabled = false;
    document.querySelectorAll("#steps li").forEach((li) => { li.className = ""; li.querySelector(".out").textContent = ""; });
    $("#comparisonSection").hidden = true;
    $("#granularity").hidden = true;
    renderSegmentList(); updateStyleControls();
    setStatus("Mesh loaded. Press “Start processing”.");
  } catch (e) { setStatus(e.message, true); }
}

async function step(name, fn) {
  const li = document.querySelector(`#steps li[data-step=${name}]`);
  li.className = "running";
  try { const out = await fn(); li.className = "done"; li.querySelector(".out").innerHTML = out || ""; }
  catch (e) { li.className = "error"; li.querySelector(".out").innerHTML = `<span class="err-text">${e.message}</span>`; throw e; }
}

async function runPipeline() {
  if (state.busy) return;
  state.busy = true; $("#startBtn").disabled = true;
  try {
    setStatus("Processing…");
    // [tool_1 modify] mesh_1 -> mesh_2
    await step("standardize", async () => {
      const r = await api("/api/standardize");
      state.mesh_2 = r.mesh_2; showMesh2();
      return `mesh_2: ${r.report.faces} faces — ${r.report.steps.join("; ")}`;
    });
    // [tool_2 extract] -> segment_count_1
    await step("extract", async () => {
      const r = await api("/api/extract");
      state.segment_count = r.segment_count; $("#segCount").value = r.segment_count;
      $("#countHistory").textContent = `segment_count_1 = ${r.segment_count} (estimated)`;
      return `segment_count_1 = <b>${r.segment_count}</b> (largest eigengap)`;
    });
    await segmentAndClassify(null);
    $("#granularity").hidden = false;
    setStatus("Review the labels, then describe a style.");
  } catch (e) { setStatus(e.message, true); }
  finally { state.busy = false; $("#startBtn").disabled = false; }
}

// [tool_2 decompose] -> [tool_2 match] -> [tool_2 assign]; shared by process 1 and process 2
async function segmentAndClassify(newCount) {
  await step("decompose", async () => {
    const r = await api("/api/decompose", newCount != null ? { segment_count: newCount } : {});
    state.segments = r; state.selected = null;
    const note = r.segment_count !== r.requested_count ? ` (requested ${r.requested_count}; tiny or disconnected parts merged/split)` : "";
    return `${r.id}: <b>${r.segment_count}</b> segments${note}`;
  });
  await step("match", async () => {
    const r = await api("/api/match");
    state.matches = r.matches;
    return `${r.id}: top-${Math.max(...r.matches.map((m) => m.rank)) + 1} similar labeled segments per segment`;
  });
  await step("assign", async () => {
    const r = await api("/api/assign");
    state.functionality_labels = Object.fromEntries(r.labels.map((l) => [l.segment, { ...l, auto: l.label }]));
    state.labelsId = r.id; state.edited = false;
    const nf = r.labels.filter((l) => l.label === "functional").length;
    return `${r.id}: ${nf} functional · ${r.labels.length - nf} aesthetic`;
  });
  paintMain(); renderSegmentList(); renderDetail(); updateStyleControls();
}

// [human modify] functionality_labels_1 -> functionality_labels_2
function modifyLabel(seg, label) {
  const l = state.functionality_labels[seg];
  if (!l || l.label === label) return;
  l.label = label;
  state.edited = Object.values(state.functionality_labels).some((x) => x.label !== x.auto);
  paintMain(); renderSegmentList(); renderDetail();
}

function selectSegment(s) {
  state.selected = s; paintMain(); renderSegmentList(); renderDetail();
}

function renderSegmentList() {
  const box = $("#segmentList");
  if (!state.segments) { box.innerHTML = `<div class="muted small">Segments appear after processing.</div>`; $("#labelSource").textContent = ""; return; }
  $("#labelSource").innerHTML = state.edited
    ? `Showing <b>functionality_labels_2</b> (your corrections; derived from ${state.labelsId})`
    : `Showing <b>${state.labelsId}</b> (automatic). Click a segment or use the toggles to correct.`;
  box.innerHTML = "";
  for (const seg of state.segments.segments) {
    const s = seg.segment, l = state.functionality_labels[s];
    const row = document.createElement("div");
    row.className = "seg-row" + (state.selected === s ? " selected" : "");
    const dotColor = state.colorMode === "segments" ? PALETTE[s % PALETTE.length] : l.label === "functional" ? "#2f6fdf" : "#e8912d";
    row.innerHTML = `<span class="dot" style="background:${dotColor}"></span>
      <span class="name">Segment ${s}<small>${seg.area_pct}% area</small>${l.label !== l.auto ? '<span class="edited">edited</span>' : ""}</span>
      <span class="lab-toggle"><button class="f ${l.label === "functional" ? "on" : ""}" title="Functional: preserved">Functional</button><button class="a ${l.label === "aesthetic" ? "on" : ""}" title="Aesthetic: may be stylized">Aesthetic</button></span>
      <span class="conf" title="classifier confidence ${Math.round(l.confidence * 100)}%"><i style="width:${Math.round(l.confidence * 100)}%"></i></span>`;
    row.onclick = () => selectSegment(s);
    const [bf, ba] = row.querySelectorAll(".lab-toggle button");
    bf.onclick = (e) => { e.stopPropagation(); modifyLabel(s, "functional"); };
    ba.onclick = (e) => { e.stopPropagation(); modifyLabel(s, "aesthetic"); };
    box.appendChild(row);
  }
}

function renderDetail() {
  const box = $("#segmentDetail");
  const s = state.selected;
  if (s == null || !state.segments) { box.hidden = true; return; }
  const l = state.functionality_labels[s];
  const ms = (state.matches || []).filter((m) => m.segment === s);
  box.hidden = false;
  box.innerHTML = `<h3>Segment ${s} <span class="tag ${l.label}">${l.label}</span>
      ${l.label !== l.auto ? `<span class="muted small">(auto: ${l.auto})</span>` : ""}</h3>
    <div class="small muted">Why the classifier said <b>${l.auto}</b> (score ${l.score}):</div>
    <ul class="reasons">${l.reasons.map((r) => `<li>${r}</li>`).join("")}</ul>
    <div class="small muted">Most similar labeled example segments (matches)</div>
    ${ms.map((m) => `<div class="match-row"><span>${m.example} · <i>${m.part}</i></span>
      <span class="bar"><i style="width:${Math.round(m.similarity * 100)}%;background:${m.label === "functional" ? "#2f6fdf" : "#e8912d"}"></i></span>
      <span class="tag ${m.label}">${m.label.slice(0, 4)}.</span></div>`).join("")}
    <div class="row" style="margin-top:8px"><button id="detF">Mark functional (F)</button><button id="detA">Mark aesthetic (A)</button></div>`;
  $("#detF").onclick = () => modifyLabel(s, "functional");
  $("#detA").onclick = () => modifyLabel(s, "aesthetic");
}

function updateStyleControls() {
  const ready = !!state.segments && Object.keys(state.functionality_labels).length > 0;
  $("#stylePrompt").disabled = !ready;
  $("#stylizeBtn").disabled = !ready || !$("#stylePrompt").value.trim() || state.busy;
}

// [human specify] style_prompt_1 -> [model modify]~ -> mesh_3
async function stylizeMesh() {
  const style_prompt = $("#stylePrompt").value.trim();
  if (!style_prompt) return;
  const labels = Object.fromEntries(Object.entries(state.functionality_labels).map(([k, v]) => [k, v.label]));
  if (!Object.values(labels).includes("aesthetic")) {
    $("#stylizeState").innerHTML = `<span class="err-text">Mark at least one segment as aesthetic first.</span>`; return;
  }
  state.busy = true; updateStyleControls();
  const t0 = Date.now();
  const tick = setInterval(() => {
    $("#stylizeState").innerHTML = `<span class="spinner"></span>Model is writing a style program for ${Object.values(labels).filter((x) => x === "aesthetic").length} aesthetic segment(s)… ${Math.round((Date.now() - t0) / 1000)}s`;
  }, 250);
  setStatus("Stylizing…");
  try {
    const r = await api("/api/stylize", { style_prompt, labels });
    state.rounds.push(r);
    state.currentRound = state.rounds.length - 1;
    $("#stylizeState").innerHTML = `<span class="ok">Done</span> in ${r.seconds}s — round ${r.round}. Review the result below; edit the prompt or labels and stylize again to compare.`;
    renderComparison();
    setStatus(`Stylized (round ${r.round}).`);
    $("#comparisonSection").scrollIntoView({ behavior: "smooth" });
  } catch (e) {
    $("#stylizeState").innerHTML = `<span class="err-text">${e.message}</span> <button id="retryBtn">Retry</button>`;
    $("#retryBtn").onclick = stylizeMesh;
    setStatus(e.message, true);
  } finally { clearInterval(tick); state.busy = false; updateStyleControls(); }
}

// [tool_3 translate] mesh_2 + mesh_3 -> comparison_1
function renderComparison() {
  const r = state.rounds[state.currentRound];
  if (!r) return;
  $("#comparisonSection").hidden = false;
  if (!compViewer) compViewer = makeViewer($("#compViewer"), { split: true });
  const g0 = smoothGeometry(state.mesh_2);
  compViewer.setMesh(0, new THREE.Mesh(g0, new THREE.MeshStandardMaterial({ color: 0xc8cbd2, roughness: 0.7, flatShading: false })));
  const g1 = smoothGeometry(r.mesh_3);
  compViewer.setMesh(1, new THREE.Mesh(g1, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 })));
  compViewer.frame(g0);
  // round chips (earlier rounds kept for comparison)
  const rb = $("#rounds"); rb.innerHTML = "";
  state.rounds.forEach((x, i) => {
    const b = document.createElement("button");
    b.textContent = `Round ${x.round}: ${x.style_prompt.slice(0, 28)}${x.style_prompt.length > 28 ? "…" : ""}`;
    b.title = x.style_prompt;
    b.className = i === state.currentRound ? "on" : "";
    b.onclick = () => { state.currentRound = i; renderComparison(); };
    rb.appendChild(b);
  });
  $("#downloadBtn").href = `/api/export/${state.sid}/${r.round}.obj`;
  $("#downloadOrigBtn").href = `/api/export/${state.sid}/original.obj`;
  const p = r.program, pres = r.preservation;
  $("#compInfo").innerHTML = `
    <div><b>Prompt:</b> “${escapeHtml(r.style_prompt)}”</div>
    <div class="muted" style="margin:4px 0 8px"><b>Interpretation:</b> ${escapeHtml(p.interpretation)}</div>
    <div><span class="swatch" style="background:${p.base_color}"></span> base colour (also used for functional regions)</div>
    <table style="margin-top:8px"><tr><th>Seg</th><th>Pattern</th><th>Depth</th><th>Freq</th><th>Colours</th></tr>
    ${p.segments.map((s) => `<tr title="${escapeHtml(s.rationale)}"><td>${s.id}</td><td>${s.pattern}</td><td>${s.amplitude.toFixed(2)}</td><td>${s.frequency.toFixed(0)}</td>
      <td><span class="swatch" style="background:${s.color}"></span> <span class="swatch" style="background:${s.accent_color}"></span></td></tr>`).join("")}
    </table>
    <h3 style="margin-top:10px">Functional geometry check</h3>
    <div class="${pres.max_functional_deviation === 0 && pres.original_functional_vertices_unchanged ? "ok" : "err-text"}">
      ${pres.functional_vertices} functional vertices · max deviation ${pres.max_functional_deviation_mm.toFixed(4)} (model units)</div>
    <div class="muted small">Largest aesthetic displacement: ${pres.max_aesthetic_displacement_mm.toFixed(2)} model units · ${pres.faces} faces.
      Functional segments in this round: ${Object.entries(r.labels).filter(([, v]) => v === "functional").map(([k]) => k).join(", ") || "none"}</div>
    ${r.warnings.length ? `<h3 style="margin-top:10px">Validation notes</h3><ul class="reasons warn">${r.warnings.map((w) => `<li>${escapeHtml(w)}</li>`).join("")}</ul>` : ""}`;
}
function escapeHtml(s) { return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

// ---------------- process 2: adjust segmentation granularity ----------------
async function resegment() {
  const k = parseInt($("#segCount").value, 10);
  if (!(k >= 2 && k <= 15)) { setStatus("Segment count must be between 2 and 15", true); return; }
  if (state.busy) return;
  if (state.edited && !confirm("Re-segmenting replaces your label corrections with new automatic labels. Continue?")) return;
  state.busy = true; $("#resegBtn").disabled = true;
  try {
    setStatus(`Re-segmenting into ${k} parts…`);
    await segmentAndClassify(k); // [human modify] segment_count -> [tool_2 decompose] -> [tool_2 match] -> [tool_2 assign]
    const hist = $("#countHistory");
    hist.textContent += ` → ${k}`;
    setStatus(`Re-segmented: ${state.segments.segment_count} segments with recomputed labels (${state.labelsId}).`);
  } catch (e) { setStatus(e.message, true); }
  finally { state.busy = false; $("#resegBtn").disabled = false; updateStyleControls(); }
}

// ---------------- wiring ----------------
async function init() {
  const info = await (await fetch("/api/info")).json();
  for (const s of info.samples) $("#sampleSelect").insertAdjacentHTML("beforeend", `<option>${s}</option>`);
  $("#examples").innerHTML = info.labeled_examples.map((e) => `<div><b>${e.name}</b>: ${e.segments.map((s) =>
    `<span class="tag ${s.label}" title="segment ${s.segment}">${s.part}</span>`).join(" ")}</div>`).join("");
  $("#sampleSelect").onchange = (e) => e.target.value && loadMesh({ sample: e.target.value });
  $("#fileInput").onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    if (f.size > 50e6) { setStatus("File too large (max 50 MB)", true); return; }
    $("#sampleSelect").value = "";
    loadMesh({ obj: await f.text(), filename: f.name });
  };
  document.querySelectorAll("#upAxis button").forEach((b) => b.onclick = () => {
    state.upAxis = b.dataset.v;
    document.querySelectorAll("#upAxis button").forEach((x) => x.classList.toggle("on", x === b));
    if ($("#sampleSelect").value) loadMesh({ sample: $("#sampleSelect").value });
    else setStatus("Up axis changed — reload the file to apply.");
  });
  document.querySelectorAll("#colorMode button").forEach((b) => b.onclick = () => {
    state.colorMode = b.dataset.v;
    document.querySelectorAll("#colorMode button").forEach((x) => x.classList.toggle("on", x === b));
    paintMain(); renderSegmentList();
  });
  $("#startBtn").onclick = runPipeline;
  $("#countMinus").onclick = () => { $("#segCount").value = Math.max(2, +$("#segCount").value - 1); };
  $("#countPlus").onclick = () => { $("#segCount").value = Math.min(15, +$("#segCount").value + 1); };
  $("#resegBtn").onclick = resegment;
  $("#stylePrompt").oninput = updateStyleControls;
  $("#stylePrompt").onkeydown = (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) stylizeMesh(); };
  document.querySelectorAll("#suggestions button").forEach((b) => b.onclick = () => {
    if ($("#stylePrompt").disabled) return;
    $("#stylePrompt").value = b.textContent; updateStyleControls();
  });
  $("#stylizeBtn").onclick = stylizeMesh;
  $("#snapshotBtn").onclick = () => {
    compViewer.render();
    const a = document.createElement("a");
    a.href = compViewer.renderer.domElement.toDataURL("image/png");
    a.download = `comparison_round${state.rounds[state.currentRound].round}.png`; a.click();
  };
  window.addEventListener("keydown", (e) => {
    if (e.target.tagName === "TEXTAREA" || e.target.tagName === "INPUT" || state.selected == null) return;
    if (e.key === "f" || e.key === "F") modifyLabel(state.selected, "functional");
    if (e.key === "a" || e.key === "A") modifyLabel(state.selected, "aesthetic");
    if (e.key === "Escape") selectSegment(null);
  });
}
init();
