// System X — HTML/JavaScript image editing interface (the design's `tool` actor) and the human steps.
//
// Names follow design.json: damagedImage, mask, restoration, paintLayer (paint-canvas),
// paintIterations, paintedImage, maskIterations, exportChoice, exportedImage.
"use strict";

const $ = (id) => document.getElementById(id);
const MASK_RGB = [255, 50, 50];
const SETUP_MAX_SIDE = 1024;

const stage = $("stage");
const baseCanvas = $("base-canvas");
const maskCanvas = $("mask-canvas"); // mask_n, drawn as opaque red where damaged
const paintCanvas = $("paint-canvas"); // paint_layer_1
const baseCtx = baseCanvas.getContext("2d", { willReadFrequently: true });
const maskCtx = maskCanvas.getContext("2d", { willReadFrequently: true });
const paintCtx = paintCanvas.getContext("2d", { willReadFrequently: true });

const state = {
  phase: "setup", // setup | training | refine
  tab: "paint", // paint | mask | export
  session: null,
  damagedImage: null, // HTMLImageElement at working resolution (damaged_image_1)
  restoration: null, // HTMLImageElement (restoration_n)
  committedMask: null, // ImageData of the mask the generator was last trained with
  rounds: [],
  viewingRound: null,
  scale: 1,
  setupMaskMode: "add",
  maskMode: "add",
  paintMode: "brush",
  lastPreview: null,
  pollTimer: null,
};

// --------------------------------------------------------------------------- utilities
function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("could not load image"));
    img.src = src;
  });
}

function readFile(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}

async function api(path, body) {
  const res = await fetch(path, body === undefined ? {} : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `${res.status} ${res.statusText}`);
  return data;
}

function setCanvasSize(w, h) {
  for (const c of [baseCanvas, maskCanvas, paintCanvas]) { c.width = w; c.height = h; }
  stage.classList.remove("empty");
  fitStage();
}

function fitStage() {
  const w = baseCanvas.width, h = baseCanvas.height;
  if (!w) return;
  const wrap = stage.parentElement.getBoundingClientRect();
  const maxW = Math.max(200, wrap.width - 40);
  const maxH = Math.max(200, window.innerHeight - 260);
  state.scale = Math.min(maxW / w, maxH / h, 3);
  for (const c of [baseCanvas, maskCanvas, paintCanvas]) {
    c.style.width = `${w * state.scale}px`;
    c.style.height = `${h * state.scale}px`;
  }
  $("zoom-info").textContent = `${w}×${h} px · ${Math.round(state.scale * 100)}%`;
}
window.addEventListener("resize", fitStage);

function drawBase(img) {
  baseCtx.clearRect(0, 0, baseCanvas.width, baseCanvas.height);
  if (img) baseCtx.drawImage(img, 0, 0, baseCanvas.width, baseCanvas.height);
}

/** Draw a mask image (white = damaged, or opaque-on-transparent) into the red mask canvas. */
function loadMaskInto(img) {
  const w = maskCanvas.width, h = maskCanvas.height;
  const tmp = document.createElement("canvas");
  tmp.width = w; tmp.height = h;
  const t = tmp.getContext("2d");
  t.drawImage(img, 0, 0, w, h);
  const src = t.getImageData(0, 0, w, h).data;
  let hasAlpha = false;
  for (let i = 3; i < src.length; i += 4) if (src[i] < 255) { hasAlpha = true; break; }
  const out = maskCtx.createImageData(w, h);
  for (let i = 0; i < src.length; i += 4) {
    const lum = 0.299 * src[i] + 0.587 * src[i + 1] + 0.114 * src[i + 2];
    const on = hasAlpha ? src[i + 3] > 127 : lum > 127;
    out.data[i] = MASK_RGB[0]; out.data[i + 1] = MASK_RGB[1]; out.data[i + 2] = MASK_RGB[2];
    out.data[i + 3] = on ? 255 : 0;
  }
  maskCtx.putImageData(out, 0, 0);
}

/** Mask canvas -> white-on-black PNG data URL (the wire format of mask_n). */
function maskToDataURL() {
  const w = maskCanvas.width, h = maskCanvas.height;
  const src = maskCtx.getImageData(0, 0, w, h).data;
  const tmp = document.createElement("canvas");
  tmp.width = w; tmp.height = h;
  const t = tmp.getContext("2d");
  const out = t.createImageData(w, h);
  let count = 0;
  for (let i = 0; i < src.length; i += 4) {
    const v = src[i + 3] > 127 ? 255 : 0;
    if (v) count++;
    out.data[i] = out.data[i + 1] = out.data[i + 2] = v;
    out.data[i + 3] = 255;
  }
  t.putImageData(out, 0, 0);
  return { url: tmp.toDataURL("image/png"), count, total: w * h };
}

function layerIsEmpty(ctx, w, h) {
  const d = ctx.getImageData(0, 0, w, h).data;
  for (let i = 3; i < d.length; i += 4) if (d[i] > 0) return false;
  return true;
}

// --------------------------------------------------------------------------- drawing (pointer)
let stroke = null; // { ctx, points, snapshot, style }

function activeLayer() {
  if (state.viewingRound !== null) return null;
  if (state.phase === "setup" && state.session === null && baseCanvas.width) return "setup-mask";
  if (state.phase !== "refine") return null;
  if (state.tab === "paint") return "paint";
  if (state.tab === "mask") return "mask";
  return null;
}

function brushSize(layer) {
  if (layer === "setup-mask") return +$("setup-brush").value;
  if (layer === "mask") return +$("mask-size").value;
  return +$("paint-size").value;
}

function toImageCoords(e) {
  const r = baseCanvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) / state.scale, y: (e.clientY - r.top) / state.scale };
}

function redrawStroke() {
  const { ctx, points, snapshot, style } = stroke;
  ctx.putImageData(snapshot, 0, 0);
  ctx.save();
  ctx.globalCompositeOperation = style.erase ? "destination-out" : "source-over";
  ctx.globalAlpha = style.alpha;
  ctx.strokeStyle = ctx.fillStyle = style.color;
  ctx.lineWidth = style.size;
  ctx.lineCap = ctx.lineJoin = "round";
  if (points.length === 1) {
    ctx.beginPath();
    ctx.arc(points[0].x, points[0].y, style.size / 2, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (const p of points.slice(1)) ctx.lineTo(p.x, p.y);
    ctx.stroke();
  }
  ctx.restore();
}

stage.addEventListener("pointerdown", (e) => {
  const layer = activeLayer();
  if (!layer) return;
  const p = toImageCoords(e);
  if (layer === "paint" && e.altKey) { // eyedropper from the visible image
    const composed = composePaintedCanvas();
    const d = composed.getContext("2d").getImageData(Math.floor(p.x), Math.floor(p.y), 1, 1).data;
    $("paint-color").value = "#" + [d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, "0")).join("");
    return;
  }
  const isMask = layer !== "paint";
  const ctx = isMask ? maskCtx : paintCtx;
  const modeRemove = layer === "setup-mask" ? state.setupMaskMode === "remove"
    : layer === "mask" ? state.maskMode === "remove" : state.paintMode === "erase";
  stroke = {
    ctx,
    points: [p],
    snapshot: ctx.getImageData(0, 0, baseCanvas.width, baseCanvas.height),
    style: {
      erase: modeRemove,
      alpha: isMask || modeRemove ? 1 : +$("paint-opacity").value / 100,
      color: isMask ? `rgb(${MASK_RGB.join(",")})` : $("paint-color").value,
      size: brushSize(layer),
    },
  };
  if (isMask) $("show-mask").checked = true, maskCanvas.classList.remove("hidden");
  stage.setPointerCapture(e.pointerId);
  redrawStroke();
});

stage.addEventListener("pointermove", (e) => {
  const layer = activeLayer();
  const cursor = $("cursor");
  if (layer) {
    const r = stage.getBoundingClientRect(), b = baseCanvas.getBoundingClientRect();
    const d = brushSize(layer) * state.scale;
    cursor.style.width = cursor.style.height = `${d}px`;
    cursor.style.left = `${e.clientX - r.left}px`;
    cursor.style.top = `${e.clientY - r.top}px`;
    cursor.classList.toggle("hidden", e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom);
  } else cursor.classList.add("hidden");
  if (!stroke) return;
  stroke.points.push(toImageCoords(e));
  redrawStroke();
});

function endStroke() {
  if (!stroke) return;
  stroke = null;
  updateSetupButton();
}
stage.addEventListener("pointerup", endStroke);
stage.addEventListener("pointercancel", endStroke);
stage.addEventListener("pointerleave", () => $("cursor").classList.add("hidden"));

function segmented(id, onChange) {
  const el = $(id);
  el.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    el.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
    onChange(b.dataset.mode);
  });
}
segmented("setup-mask-mode", (m) => (state.setupMaskMode = m));
segmented("mask-mode", (m) => (state.maskMode = m));
segmented("paint-mode", (m) => (state.paintMode = m));

$("show-mask").addEventListener("change", (e) => maskCanvas.classList.toggle("hidden", !e.target.checked));

// --------------------------------------------------------------------------- process 1 setup
let setupImageURL = null;

async function setDamagedImage(src) {
  const img = await loadImage(src);
  const s = Math.min(1, SETUP_MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.round(img.naturalWidth * s), h = Math.round(img.naturalHeight * s);
  setCanvasSize(w, h); // resizing also clears any earlier mask
  drawBase(img);
  setupImageURL = baseCanvas.toDataURL("image/png");
  $("compare-btn").disabled = true;
  updateSetupButton();
}

async function setMaskImage(src) {
  if (!baseCanvas.width) throw new Error("load the damaged image first");
  loadMaskInto(await loadImage(src));
  updateSetupButton();
}

function updateSetupButton() {
  if (state.phase !== "setup" || state.session) return;
  const ready = !!setupImageURL && !layerIsEmpty(maskCtx, maskCanvas.width, maskCanvas.height);
  $("start-btn").disabled = !ready;
}

$("image-file").addEventListener("change", async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  $("setup-error").textContent = "";
  try { await setDamagedImage(await readFile(f)); } catch (err) { $("setup-error").textContent = err.message; }
});
$("mask-file").addEventListener("change", async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  $("setup-error").textContent = "";
  try { await setMaskImage(await readFile(f)); } catch (err) { $("setup-error").textContent = err.message; }
});
$("sample-btn").addEventListener("click", async () => {
  $("setup-error").textContent = "";
  try {
    await setDamagedImage("sample/damaged.png");
    await setMaskImage("sample/mask.png");
  } catch (err) { $("setup-error").textContent = `${err.message} — run scripts/make_sample.py`; }
});
$("clear-mask-btn").addEventListener("click", () => {
  maskCtx.clearRect(0, 0, maskCanvas.width, maskCanvas.height);
  updateSetupButton();
});

$("start-btn").addEventListener("click", async () => {
  const mask = maskToDataURL();
  $("setup-error").textContent = "";
  $("start-btn").disabled = true;
  try {
    const s = await api("/api/sessions", { image: setupImageURL, mask: mask.url });
    state.session = s;
    setCanvasSize(s.width, s.height);
    state.damagedImage = await loadImage(s.damaged_image);
    drawBase(state.damagedImage);
    loadMaskInto(await loadImage(s.mask));
    state.committedMask = maskCtx.getImageData(0, 0, s.width, s.height);
    $("setup").classList.add("hidden");
    $("compare-btn").disabled = false;
    $("session-info").textContent = `session ${s.id}`;
    startTraining(s.job);
  } catch (err) {
    $("setup-error").textContent = err.message;
    $("start-btn").disabled = false;
  }
});

// --------------------------------------------------------------------------- training jobs ([model train] + [model translate])
const JOB_TITLES = {
  initial: "Training generator on the damaged image…",
  paint: "Training on the painted image…",
  mask: "Training with the edited mask…",
};

function startTraining(job) {
  state.phase = "training";
  state.lastPreview = null;
  stage.classList.add("busy");
  $("refine").classList.add("hidden");
  $("progress-card").classList.remove("hidden");
  $("cancel-btn").classList.remove("hidden");
  $("job-error").textContent = "";
  $("progress-title").textContent = JOB_TITLES[job?.kind] || "Training…";
  showProgress(job);
  clearInterval(state.pollTimer);
  state.pollTimer = setInterval(poll, 400);
}

function showProgress(job) {
  if (!job) return;
  const pct = job.total ? (100 * job.done) / job.total : 0;
  $("progress-bar").style.width = `${pct}%`;
  const loss = job.loss == null ? "–" : job.loss.toExponential(2);
  $("progress-text").textContent = `iteration ${job.done} / ${job.total} · loss ${loss} · ${job.elapsed ?? 0}s`;
}

let polling = false;
async function poll() {
  if (polling || !state.session) return;
  polling = true;
  try {
    const s = await api(`/api/sessions/${state.session.id}?rounds=0`);
    const job = s.job;
    showProgress(job);
    if (job?.preview && job.preview !== state.lastPreview && state.viewingRound === null) {
      state.lastPreview = job.preview;
      drawBase(await loadImage(job.preview)); // live intermediate restoration
    }
    if (job && !job.running) {
      clearInterval(state.pollTimer);
      await finishTraining(job);
    }
  } catch (err) {
    $("job-error").textContent = err.message;
  } finally {
    polling = false;
  }
}

async function finishTraining(job) {
  const s = await api(`/api/sessions/${state.session.id}`);
  state.session = s;
  state.rounds = s.rounds;
  stage.classList.remove("busy");
  $("cancel-btn").classList.add("hidden");
  if (job.error) {
    $("job-error").textContent = job.error;
  } else {
    $("progress-title").textContent = `Done — round ${s.rounds.length}`;
  }
  if (state.rounds.length) {
    state.restoration = await loadImage(state.rounds[state.rounds.length - 1].image);
  }
  // Loop closes: back to restoration_n + mask_n + generator_n; the paint layer is consumed.
  paintCtx.clearRect(0, 0, paintCanvas.width, paintCanvas.height);
  state.committedMask = maskCtx.getImageData(0, 0, maskCanvas.width, maskCanvas.height);
  state.phase = state.restoration ? "refine" : "setup";
  state.viewingRound = null;
  showCurrent();
  renderHistory();
  $("refine").classList.toggle("hidden", !state.restoration);
  $("show-mask").checked = state.tab === "mask";
  maskCanvas.classList.toggle("hidden", state.tab !== "mask");
  $("session-info").textContent =
    `session ${s.id} · generator v${s.generator_version} (${s.generator_iterations} it) · mask v${s.mask_version}`;
}

$("cancel-btn").addEventListener("click", () => {
  if (state.session) api(`/api/sessions/${state.session.id}/cancel`, {}).catch(() => {});
});

// --------------------------------------------------------------------------- views: current, rounds, compare
function showCurrent() {
  state.viewingRound = null;
  $("stage-banner").classList.add("hidden");
  paintCanvas.classList.remove("hidden");
  drawBase(state.restoration || state.damagedImage);
  renderHistory();
}

async function viewRound(i) {
  if (state.phase === "training") return;
  if (i === state.rounds.length - 1) return showCurrent();
  state.viewingRound = i;
  const r = state.rounds[i];
  drawBase(await loadImage(r.image));
  paintCanvas.classList.add("hidden");
  const b = $("stage-banner");
  b.innerHTML = `Viewing round ${r.round} (${r.kind}, ${r.total_iterations} total iterations) — read only <button class="ghost">Back to current</button>`;
  b.querySelector("button").onclick = showCurrent;
  b.classList.remove("hidden");
  renderHistory();
}

function renderHistory() {
  const list = $("history-list");
  $("history").classList.toggle("hidden", state.rounds.length === 0);
  list.innerHTML = "";
  state.rounds.forEach((r, i) => {
    const el = document.createElement("div");
    el.className = "round";
    if (i === state.rounds.length - 1) el.classList.add("current");
    if (i === state.viewingRound) el.classList.add("viewing");
    el.innerHTML = `<img alt="round ${r.round}" src="${r.image}"><div>#${r.round} · ${r.kind} · +${r.iterations}</div>`;
    el.onclick = () => viewRound(i);
    list.appendChild(el);
  });
}

const compareBtn = $("compare-btn");
function compareOn() {
  if (!state.damagedImage || state.phase === "training") return;
  drawBase(state.damagedImage);
  paintCanvas.classList.add("hidden");
}
function compareOff() {
  if (!state.damagedImage || state.phase === "training") return;
  if (state.viewingRound !== null) viewRound(state.viewingRound); else showCurrent();
}
compareBtn.addEventListener("pointerdown", compareOn);
compareBtn.addEventListener("pointerup", compareOff);
compareBtn.addEventListener("pointerleave", compareOff);

// --------------------------------------------------------------------------- tabs
$("tabs").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  state.tab = b.dataset.tab;
  $("tabs").querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
  document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("hidden", t.dataset.tab !== state.tab));
  // The mask overlay is on in Mask mode and off by default elsewhere (toggle stays available).
  $("show-mask").checked = state.tab === "mask";
  maskCanvas.classList.toggle("hidden", state.tab !== "mask");
});

// --------------------------------------------------------------------------- process 2: painting-guided refinement
/** [tool compose]: restoration_1 + paint_layer_1 -> painted_image_1. */
function composePaintedCanvas() {
  const c = document.createElement("canvas");
  c.width = baseCanvas.width; c.height = baseCanvas.height;
  const ctx = c.getContext("2d");
  ctx.drawImage(state.restoration, 0, 0, c.width, c.height);
  ctx.drawImage(paintCanvas, 0, 0);
  return c;
}
function composePaintedImage() {
  return composePaintedCanvas().toDataURL("image/png");
}

$("paint-clear").addEventListener("click", () => paintCtx.clearRect(0, 0, paintCanvas.width, paintCanvas.height));

$("paint-apply").addEventListener("click", async () => {
  if (layerIsEmpty(paintCtx, paintCanvas.width, paintCanvas.height)) {
    $("job-error").textContent = "";
    if (!confirm("The paint layer is empty. Continue training on the current restoration anyway?")) return;
  }
  const paintIterations = clampIterations($("paint-iterations"));
  const paintedImage = composePaintedImage();
  // Show the composite while the generator trains on it.
  drawBase(await loadImage(paintedImage));
  paintCtx.clearRect(0, 0, paintCanvas.width, paintCanvas.height);
  try {
    const s = await api(`/api/sessions/${state.session.id}/paint`, { painted_image: paintedImage, iterations: paintIterations });
    startTraining(s.job);
  } catch (err) {
    showCurrent();
    alert(err.message);
  }
});

function clampIterations(input) {
  const n = Math.max(1, Math.min(5000, Math.round(+input.value || 300)));
  input.value = n;
  return n;
}

// --------------------------------------------------------------------------- process 3: mask-guided refinement
$("mask-reset").addEventListener("click", () => {
  if (state.committedMask) maskCtx.putImageData(state.committedMask, 0, 0);
});

$("mask-apply").addEventListener("click", async () => {
  const maskIterations = clampIterations($("mask-iterations"));
  const mask = maskToDataURL(); // mask_2
  if (mask.count === mask.total) return alert("The mask covers the whole image; leave some pixels to learn from.");
  try {
    const s = await api(`/api/sessions/${state.session.id}/mask`, { mask: mask.url, iterations: maskIterations });
    startTraining(s.job);
  } catch (err) {
    alert(err.message);
  }
});

// --------------------------------------------------------------------------- process 1 again (restart with current mask)
$("restart-btn").addEventListener("click", async () => {
  if (!confirm("Discard the trained generator and restart the initial restoration with the current mask?")) return;
  try {
    // Restart uses the committed mask; send pending edits through the mask flow first if wanted.
    if (state.committedMask) maskCtx.putImageData(state.committedMask, 0, 0);
    const s = await api(`/api/sessions/${state.session.id}/restart`, {});
    startTraining(s.job);
  } catch (err) {
    alert(err.message);
  }
});

// --------------------------------------------------------------------------- process 4: export
/** [tool execute]: restoration_1 + export_choice_1 -> exported_image_1 (a downloaded file). */
function exportRestoration(exportChoice) {
  const [content, format] = exportChoice.split("-");
  const w = baseCanvas.width, h = baseCanvas.height;
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d");
  ctx.drawImage(state.restoration, 0, 0, w, h);
  if (content === "merged" && state.damagedImage && state.committedMask) {
    const out = ctx.getImageData(0, 0, w, h);
    const t = document.createElement("canvas");
    t.width = w; t.height = h;
    const tctx = t.getContext("2d");
    tctx.drawImage(state.damagedImage, 0, 0, w, h);
    const orig = tctx.getImageData(0, 0, w, h).data;
    const m = state.committedMask.data;
    for (let i = 0; i < out.data.length; i += 4) {
      if (m[i + 3] <= 127) { out.data[i] = orig[i]; out.data[i + 1] = orig[i + 1]; out.data[i + 2] = orig[i + 2]; }
    }
    ctx.putImageData(out, 0, 0);
  }
  const type = format === "jpeg" ? "image/jpeg" : "image/png";
  c.toBlob((blob) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `restoration-round${state.rounds.length}-${content}.${format === "jpeg" ? "jpg" : "png"}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }, type, 0.95);
}

$("export-btn").addEventListener("click", () => {
  if (!state.restoration) return;
  exportRestoration($("export-choice").value);
});
