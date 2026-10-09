// System X — UI and process orchestration.
// Process 1 (Add):      human specify -> model_1 generate~ -> model_2 extract -> tool translate -> model_3 modify~ -> human select
// Process 2 (Refine):   human modify (prompt_1 -> prompt_2) -> model_3 modify~ -> refined_image
// Process 3 (Subtract): human specify -> model_2 extract -> tool translate -> model_3 modify~ -> human select
import {
  DEFAULT_EDIT_SETTINGS,
  DEFAULT_SUBTRACT_SETTINGS,
  type EditSettings,
  type ModifyRequest,
  type ModifyResponse,
  type Point,
  type Stroke,
  type SubtractSettings,
} from "../shared/types.js";
import {
  cloneCanvas,
  compositeResult,
  type Conditions,
  ctx2d,
  drawStroke,
  loadImage,
  makeCanvas,
  svgToCanvas,
  translateAdd,
  translateSubtract,
} from "./conditions.js";
import { fitSize, simplify } from "./geometry.js";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

// ---------------- state (named after design identifiers) ----------------
interface Version { canvas: HTMLCanvasElement; label: string; edges?: HTMLCanvasElement }
interface Candidate { id: string; canvas: HTMLCanvasElement; summary: string }
interface Run {
  mode: "add" | "subtract";
  conditions?: Conditions; // edge_condition_1 + color_condition_1 + mask_1 (or subtract_*)
  editSettings?: EditSettings;
  subtractSettings?: SubtractSettings;
  candidates: Candidate[]; // image_2, refined_image_1.. / subtracted_image_1
  selected?: string;
  refineCount: number;
}

const state = {
  versions: [] as Version[], // accepted versions of image_1 (earlier rounds kept for revert)
  current: -1,
  brushStrokes: [] as Stroke[], // brush_strokes_1*
  subtractStrokes: [] as Stroke[], // subtract_strokes_1*
  editSettings: { ...DEFAULT_EDIT_SETTINGS } as EditSettings, // edit_settings_1
  subtractSettings: { ...DEFAULT_SUBTRACT_SETTINGS } as SubtractSettings, // subtract_settings_1
  brushMode: "edge" as Stroke["kind"],
  prompt: "", // prompt_1 / prompt_2
  run: null as Run | null,
  busy: false,
  preview: null as HTMLCanvasElement | null,
};

const image1 = () => state.versions[state.current]?.canvas;

// ---------------- API ----------------
async function api<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
  return json as T;
}
const png = (c: HTMLCanvasElement) => c.toDataURL("image/png");

// ---------------- canvas rendering ----------------
const base = $<HTMLCanvasElement>("base");
const overlay = $<HTMLCanvasElement>("overlay");

function render() {
  const img = state.preview ?? image1();
  if (!img) return;
  if (base.width !== img.width || base.height !== img.height) {
    base.width = overlay.width = img.width;
    base.height = overlay.height = img.height;
  }
  const bc = ctx2d(base);
  bc.clearRect(0, 0, base.width, base.height);
  bc.drawImage(img, 0, 0);
  renderOverlay();
}

function strokeStyle(s: Stroke) {
  if (s.kind === "edge") return { style: "rgba(255,255,255,0.95)", outline: "rgba(0,0,0,0.6)" };
  if (s.kind === "color") return { style: s.color, outline: null };
  return { style: "rgba(230,40,60,0.45)", outline: null };
}

function renderStrokes(ctx: CanvasRenderingContext2D, strokes: Stroke[]) {
  for (const s of strokes) {
    const { style, outline } = strokeStyle(s);
    if (outline) drawStroke(ctx, s, outline, s.size + 2);
    drawStroke(ctx, s, style, s.size);
  }
}

function renderOverlay() {
  const oc = ctx2d(overlay);
  oc.clearRect(0, 0, overlay.width, overlay.height);
  if (state.preview) return;
  renderStrokes(oc, state.brushStrokes);
  renderStrokes(oc, state.subtractStrokes);
}

// ---------------- human specify: drawing strokes ----------------
let drawing: Stroke | null = null;
function toImage(e: PointerEvent): Point {
  const r = overlay.getBoundingClientRect();
  return { x: ((e.clientX - r.left) / r.width) * overlay.width, y: ((e.clientY - r.top) / r.height) * overlay.height };
}
overlay.addEventListener("pointerdown", (e) => {
  if (!image1() || state.preview) return;
  overlay.setPointerCapture(e.pointerId);
  const kind = state.brushMode;
  const size = kind === "erase" ? state.subtractSettings.brushSize : state.editSettings.brushSize;
  drawing = { kind, color: state.editSettings.color, size, points: [toImage(e)] };
  (kind === "erase" ? state.subtractStrokes : state.brushStrokes).push(drawing);
  renderOverlay();
});
overlay.addEventListener("pointermove", (e) => {
  if (!drawing) return;
  drawing.points.push(toImage(e));
  renderOverlay();
});
const endStroke = () => {
  if (drawing) drawing.points = simplify(drawing.points);
  drawing = null;
  updateControls();
};
overlay.addEventListener("pointerup", endStroke);
overlay.addEventListener("pointercancel", endStroke);

// ---------------- image_1 versions ----------------
function pushVersion(canvas: HTMLCanvasElement, label: string) {
  state.versions = state.versions.slice(0, state.current + 1);
  state.versions.push({ canvas, label });
  state.current = state.versions.length - 1;
  renderHistory();
  render();
}

function renderHistory() {
  const h = $("history");
  h.innerHTML = "";
  state.versions.forEach((v, i) => {
    const img = document.createElement("img");
    img.src = png(v.canvas);
    img.title = v.label;
    if (i === state.current) img.className = "current";
    img.onclick = () => {
      if (state.busy) return;
      state.current = i;
      clearRun();
      renderHistory();
      render();
    };
    h.append(img);
  });
}

async function setImageFromSource(src: string, label: string) {
  const img = await loadImage(src);
  const { width, height } = fitSize(img.naturalWidth, img.naturalHeight, 512);
  const c = makeCanvas(width, height);
  ctx2d(c).drawImage(img, 0, 0, width, height);
  state.versions = [];
  state.current = -1;
  state.brushStrokes = [];
  state.subtractStrokes = [];
  clearRun();
  pushVersion(c, label);
  updateControls();
}

function sampleImage(): HTMLCanvasElement {
  const c = makeCanvas(512, 384);
  const g = ctx2d(c);
  const sky = g.createLinearGradient(0, 0, 0, 260);
  sky.addColorStop(0, "#6fb3e8");
  sky.addColorStop(1, "#d8ecf7");
  g.fillStyle = sky;
  g.fillRect(0, 0, 512, 384);
  g.fillStyle = "#ffd75e";
  g.beginPath(); g.arc(410, 80, 34, 0, Math.PI * 2); g.fill();
  g.fillStyle = "#7fb069";
  g.beginPath(); g.moveTo(0, 260); g.quadraticCurveTo(140, 180, 300, 250); g.quadraticCurveTo(420, 300, 512, 230); g.lineTo(512, 384); g.lineTo(0, 384); g.fill();
  g.fillStyle = "#5c8f4a";
  g.fillRect(0, 300, 512, 84);
  g.fillStyle = "#c7643d"; g.fillRect(90, 230, 110, 80);
  g.fillStyle = "#8a3b25"; g.beginPath(); g.moveTo(80, 232); g.lineTo(145, 180); g.lineTo(210, 232); g.fill();
  g.fillStyle = "#5a3a22"; g.fillRect(132, 268, 26, 42);
  g.fillStyle = "#cfe8ff"; g.fillRect(100, 245, 22, 18); g.fillRect(170, 245, 22, 18);
  g.fillStyle = "#6b4a2b"; g.fillRect(350, 240, 14, 70);
  g.fillStyle = "#3f7d3a"; g.beginPath(); g.arc(357, 225, 36, 0, Math.PI * 2); g.fill();
  return c;
}

// ---------------- pipeline step display ----------------
interface StepView { el: HTMLLIElement; t0: number; timer?: number }
function startSteps(labels: string[]): StepView[] {
  const ol = $("steps");
  ol.innerHTML = "";
  $("error").hidden = true;
  return labels.map((l) => {
    const el = document.createElement("li");
    el.textContent = l;
    ol.append(el);
    return { el, t0: 0 };
  });
}
async function step<T>(sv: StepView, fn: () => Promise<T> | T): Promise<T> {
  const label = sv.el.textContent ?? "";
  sv.t0 = performance.now();
  sv.el.className = "running";
  sv.el.innerHTML = `<span class="spinner"></span>${label}<span class="t"></span>`;
  sv.timer = window.setInterval(() => {
    const t = sv.el.querySelector(".t");
    if (t) t.textContent = `${((performance.now() - sv.t0) / 1000).toFixed(0)}s`;
  }, 500);
  try {
    const out = await fn();
    sv.el.className = "done";
    sv.el.innerHTML = `✓ ${label}<span class="t">${((performance.now() - sv.t0) / 1000).toFixed(1)}s</span>`;
    return out;
  } catch (e) {
    sv.el.className = "failed";
    sv.el.textContent = `✗ ${label}`;
    throw e;
  } finally {
    clearInterval(sv.timer);
  }
}
function showError(e: unknown) {
  const el = $("error");
  el.hidden = false;
  el.textContent = e instanceof Error ? e.message : String(e);
}

// ---------------- model_2 extract (edges_1 is carried forward per image_1 version) ----------------
async function getEdges(): Promise<HTMLCanvasElement> {
  const v = state.versions[state.current];
  if (v.edges) return v.edges;
  const { width, height } = v.canvas;
  const { svg } = await api<{ svg: string }>("/api/edges", { image: png(v.canvas), width, height });
  v.edges = await svgToCanvas(svg, width, height);
  return v.edges;
}

// ---------------- model_3 modify ----------------
async function modify(run: Run, image: HTMLCanvasElement, prompt?: string): Promise<{ canvas: HTMLCanvasElement; summary: string }> {
  const c = run.conditions!;
  const req: ModifyRequest = {
    mode: run.mode,
    image: png(image),
    edgeCondition: png(c.edgeCondition),
    colorCondition: png(c.colorCondition),
    mask: png(c.mask),
    prompt,
    editSettings: run.editSettings,
    subtractSettings: run.subtractSettings,
    width: image.width,
    height: image.height,
  };
  const res = await api<ModifyResponse>("/api/modify", req);
  const painting = await svgToCanvas(res.svg, image.width, image.height);
  // Add: layer over image_1. Subtract: layer over subtract_color_condition (blurred surroundings inside the mask).
  const under = run.mode === "subtract" ? c.colorCondition : image;
  return { canvas: compositeResult(image, painting, c.mask, under), summary: res.summary };
}

// ---------------- Process 1: Add ----------------
async function runAdd() {
  const img = image1();
  if (!img || state.brushStrokes.length === 0 || state.busy) return;
  const strokes = state.brushStrokes.map((s) => ({ ...s, points: [...s.points] }));
  const settings = { ...state.editSettings };
  const run: Run = { mode: "add", editSettings: settings, candidates: [], refineCount: 0 };
  setRun(run);
  state.busy = true;
  updateControls();
  const [s1, s2, s3, s4] = startSteps([
    "model_1 generate · guess prompt from strokes",
    "model_2 extract · edge map of image",
    "tool translate · edge/colour conditions + mask",
    "model_3 modify · repaint masked region",
    "human select · accept or discard",
  ]);
  try {
    // Overlay of strokes on image_1 so model_1 sees brush_strokes* in context.
    const overlayCanvas = cloneCanvas(img);
    renderStrokes(ctx2d(overlayCanvas), strokes);
    // model_1 and model_2 depend on disjoint inputs, so both requests start together.
    const promptP = step(s1, async () => {
      const { prompt } = await api<{ prompt: string }>("/api/guess-prompt", {
        image: png(img), strokesOverlay: png(overlayCanvas), strokes, settings,
      });
      state.prompt = prompt;
      ($("prompt") as HTMLTextAreaElement).value = prompt;
      return prompt;
    });
    const edgesP = step(s2, getEdges);
    const [prompt, edges] = await Promise.all([promptP, edgesP]);
    run.conditions = await step(s3, () => translateAdd(img, edges, strokes, settings));
    state.brushStrokes = []; // brush_strokes* are consumed by translate
    renderConditions(run.conditions);
    renderOverlay();
    const out = await step(s4, () => modify(run, img, prompt));
    addCandidate(run, "image_2", out.canvas, out.summary);
  } catch (e) {
    showError(e);
  } finally {
    state.busy = false;
    updateControls();
  }
}

// ---------------- Process 2: refine prompt and regenerate ----------------
async function runRefine() {
  const run = state.run;
  const img = image1();
  const prompt = ($("prompt") as HTMLTextAreaElement).value.trim();
  if (!run || run.mode !== "add" || !run.conditions || !img || !prompt || state.busy) return;
  state.prompt = prompt; // prompt_2
  state.busy = true;
  updateControls();
  const [s1, s2] = startSteps(["human modify · edited prompt", "model_3 modify · repaint with new prompt"]);
  try {
    await step(s1, () => prompt);
    const out = await step(s2, () => modify(run, img, prompt));
    run.refineCount += 1;
    addCandidate(run, `refined_image_${run.refineCount}`, out.canvas, `“${prompt}” — ${out.summary}`);
  } catch (e) {
    showError(e);
  } finally {
    state.busy = false;
    updateControls();
  }
}

// ---------------- Process 3: Subtract ----------------
async function runSubtract() {
  const img = image1();
  if (!img || state.subtractStrokes.length === 0 || state.busy) return;
  const strokes = state.subtractStrokes.map((s) => ({ ...s, points: [...s.points] }));
  const settings = { ...state.subtractSettings };
  const run: Run = { mode: "subtract", subtractSettings: settings, candidates: [], refineCount: 0 };
  setRun(run);
  state.busy = true;
  updateControls();
  const [s1, s2, s3] = startSteps([
    "model_2 extract · edge map of image",
    "tool translate · subtract conditions + mask",
    "model_3 modify · fill removed region",
    "human select · accept or discard",
  ]);
  try {
    const edges = await step(s1, getEdges);
    run.conditions = await step(s2, () => translateSubtract(img, edges, strokes, settings));
    state.subtractStrokes = [];
    renderConditions(run.conditions);
    renderOverlay();
    const out = await step(s3, () => modify(run, img));
    addCandidate(run, "subtracted_image_1", out.canvas, out.summary);
  } catch (e) {
    showError(e);
  } finally {
    state.busy = false;
    updateControls();
  }
}

// ---------------- human select ----------------
function setRun(run: Run | null) {
  state.run = run;
  state.preview = null;
  if (!run) $("steps").innerHTML = "";
  if (!run || run.mode === "subtract") {
    state.prompt = "";
    ($("prompt") as HTMLTextAreaElement).value = "";
  }
  renderCandidates();
  if (!run) renderConditions(null);
  render();
}
function clearRun() {
  setRun(null);
}

function addCandidate(run: Run, id: string, canvas: HTMLCanvasElement, summary: string) {
  if (state.run !== run) return; // user moved on
  run.candidates.push({ id, canvas, summary });
  selectCandidate(id);
}

function selectCandidate(id: string) {
  const run = state.run;
  if (!run) return;
  run.selected = id;
  state.preview = run.candidates.find((c) => c.id === id)?.canvas ?? null;
  renderCandidates();
  render();
  updateControls();
}

function renderCandidates() {
  const box = $("candidates");
  box.innerHTML = "";
  const run = state.run;
  if (!run || run.candidates.length === 0) {
    box.innerHTML = '<p class="muted">No results yet.</p>';
  } else {
    for (const c of run.candidates) {
      const fig = document.createElement("figure");
      if (c.id === run.selected) fig.className = "sel";
      fig.innerHTML = `<img src="${png(c.canvas)}" alt="${c.id}"><figcaption><b>${c.id}</b><br></figcaption>`;
      fig.querySelector("figcaption")!.append(c.summary);
      fig.onclick = () => selectCandidate(c.id);
      box.append(fig);
    }
  }
  const badge = $("preview-badge");
  badge.hidden = !state.preview;
  if (run?.selected) badge.textContent = `Previewing ${run.selected} — accept or discard on the right`;
  $("stage-actions").hidden = !state.preview;
}

function renderConditions(c: Conditions | null) {
  const box = $("conditions");
  if (!c) {
    box.innerHTML = '<p class="muted">Shown after translate.</p>';
    return;
  }
  const sub = state.run?.mode === "subtract" ? "subtract_" : "";
  const edges = state.versions[state.current]?.edges;
  const items: [string, HTMLCanvasElement | undefined][] = [
    ["edges_1", edges],
    [`${sub}edge_condition_1`, c.edgeCondition],
    [`${sub}color_condition_1`, c.colorCondition],
    [`${sub}mask_1`, c.mask],
  ];
  box.innerHTML = "";
  for (const [name, canvas] of items) {
    if (!canvas) continue;
    const fig = document.createElement("figure");
    fig.innerHTML = `<img src="${png(canvas)}" alt="${name}"><figcaption>${name}</figcaption>`;
    box.append(fig);
  }
}

function accept() {
  const run = state.run;
  const cand = run?.candidates.find((c) => c.id === run.selected);
  if (!run || !cand || state.busy) return;
  clearRun();
  pushVersion(cand.canvas, `${cand.id}: ${cand.summary}`);
  updateControls();
}
function discard() {
  if (state.busy) return;
  clearRun();
  updateControls();
}

// ---------------- controls ----------------
function updateControls() {
  const has = !!image1();
  const busy = state.busy;
  const previewing = !!state.preview;
  ($("run-add") as HTMLButtonElement).disabled = !has || busy || previewing || state.brushStrokes.length === 0;
  ($("run-sub") as HTMLButtonElement).disabled = !has || busy || previewing || state.subtractStrokes.length === 0;
  for (const id of ["add-undo", "add-clear"]) ($(id) as HTMLButtonElement).disabled = state.brushStrokes.length === 0;
  for (const id of ["sub-undo", "sub-clear"]) ($(id) as HTMLButtonElement).disabled = state.subtractStrokes.length === 0;
  const canRefine = state.run?.mode === "add" && !!state.run.conditions && !busy;
  ($("prompt") as HTMLTextAreaElement).disabled = !canRefine;
  ($("regenerate") as HTMLButtonElement).disabled = !canRefine;
  const hasCand = !!state.run?.selected;
  ($("accept") as HTMLButtonElement).disabled = !hasCand || busy;
  ($("discard") as HTMLButtonElement).disabled = !state.run || busy;
  overlay.style.cursor = previewing ? "not-allowed" : "crosshair";
}

function bindRange(id: string, get: () => number, set: (v: number) => void) {
  const input = $<HTMLInputElement>(id);
  const out = $<HTMLOutputElement>(`${id}-v`);
  input.value = String(get());
  out.value = `${get()} px`;
  input.oninput = () => {
    set(Number(input.value));
    out.value = `${input.value} px`;
  };
}
function bindSelect<T extends string>(id: string, get: () => T, set: (v: T) => void) {
  const el = $<HTMLSelectElement>(id);
  el.value = get();
  el.onchange = () => set(el.value as T);
}

function init() {
  const es = state.editSettings;
  const ss = state.subtractSettings;
  bindRange("es-size", () => es.brushSize, (v) => (es.brushSize = v));
  bindRange("es-pad", () => es.maskPadding, (v) => (es.maskPadding = v));
  bindRange("ss-size", () => ss.brushSize, (v) => (ss.brushSize = v));
  bindRange("ss-pad", () => ss.maskPadding, (v) => (ss.maskPadding = v));
  bindSelect("es-shape", () => es.maskShape, (v) => (es.maskShape = v));
  bindSelect("es-strength", () => es.strength, (v) => (es.strength = v));
  bindSelect("ss-fill", () => ss.fill, (v) => (ss.fill = v));
  const color = $<HTMLInputElement>("es-color");
  color.value = es.color;
  color.oninput = () => (es.color = color.value);

  document.querySelectorAll<HTMLButtonElement>("#brush-modes button").forEach((b) => {
    b.onclick = () => {
      state.brushMode = b.dataset.mode as Stroke["kind"];
      document.querySelectorAll("#brush-modes button").forEach((x) => x.classList.toggle("on", x === b));
      const erase = state.brushMode === "erase";
      $("edit-settings").hidden = erase;
      $("subtract-settings").hidden = !erase;
      if (!erase) {
        es.brushKind = state.brushMode as EditSettings["brushKind"];
        // Sensible default sizes: thin for sketch lines, thicker for colour.
        if (es.brushKind === "color" && es.brushSize < 10) es.brushSize = 18;
        if (es.brushKind === "edge" && es.brushSize > 10) es.brushSize = 4;
        $<HTMLInputElement>("es-size").value = String(es.brushSize);
        $<HTMLOutputElement>("es-size-v").value = `${es.brushSize} px`;
      }
    };
  });

  $("add-undo").onclick = () => { state.brushStrokes.pop(); renderOverlay(); updateControls(); };
  $("add-clear").onclick = () => { state.brushStrokes = []; renderOverlay(); updateControls(); };
  $("sub-undo").onclick = () => { state.subtractStrokes.pop(); renderOverlay(); updateControls(); };
  $("sub-clear").onclick = () => { state.subtractStrokes = []; renderOverlay(); updateControls(); };
  $("run-add").onclick = runAdd;
  $("run-sub").onclick = runSubtract;
  $("regenerate").onclick = runRefine;
  $("accept").onclick = accept;
  $("discard").onclick = discard;

  const hold = $("hold-original");
  const showOrig = (on: boolean) => {
    const img = on ? image1() : state.preview;
    if (img) ctx2d(base).drawImage(img, 0, 0);
  };
  hold.onpointerdown = () => showOrig(true);
  hold.onpointerup = hold.onpointerleave = () => showOrig(false);

  $<HTMLInputElement>("upload").onchange = (e) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = () => setImageFromSource(String(r.result), "uploaded image").catch(showError);
    r.readAsDataURL(f);
  };
  $("sample").onclick = () => setImageFromSource(png(sampleImage()), "sample image").catch(showError);

  setImageFromSource(png(sampleImage()), "sample image").catch(showError);
}

init();
