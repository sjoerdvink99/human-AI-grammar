// Application flows. Process 1: speech -> prompt. Process 2: generate (text -> images -> cutout -> 3D -> scene).
// Process 3: retrieve (text -> library search -> thumbnail -> download -> scene). Both end in human modify.
import { ENVIRONMENTS, type Asset, type Environment, type GeneratedImage, type LibraryHit, type PrimitiveModel } from "../shared/types.ts";
import { composeAugmentedPrompt, composeSearchQuery } from "../shared/compose.ts";
import { removeBackground } from "../shared/bgremove.ts";
import { SceneStore, parseSceneDoc } from "./scene.ts";
import { Viewer } from "./viewer.ts";
import { listen, speechSupported, type SpeechSession } from "./speech.ts";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const store = new SceneStore();
const viewer = new Viewer($("viewport"), store);

// ---------------- application state, named after the design's identifiers ----------------
const state = {
  prompt: "", // prompt_1
  augmentedPrompt: "", // augmented_prompt_1
  images: [] as GeneratedImage[], // images_1 (*)
  image: null as GeneratedImage | null, // image_1
  imageCutout: "", // image_2 (PNG data URL)
  generatedModel: null as PrimitiveModel | null, // generated_model_1
  searchQuery: "", // search_query_1
  thumbnails: [] as LibraryHit[], // thumbnails_1 (*)
  thumbnail: null as LibraryHit | null, // thumbnail_1
  busy: false,
  run: 0, // increments on each new request so stale responses are ignored
};

// ---------------- helpers ----------------
function toast(msg: string, kind: "info" | "error" = "info") {
  const t = $("toast");
  t.textContent = msg;
  t.className = kind;
  t.hidden = false;
  clearTimeout((toast as unknown as { h?: number }).h);
  (toast as unknown as { h?: number }).h = window.setTimeout(() => (t.hidden = true), kind === "error" ? 7000 : 3500);
}

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `${res.status} ${res.statusText}`);
  return body as T;
}

const svgUrl = (svg: string) => "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);

function setBusy(b: boolean) {
  state.busy = b;
  for (const id of ["btn-generate", "btn-search", "btn-regenerate", "btn-retry3d"]) $<HTMLButtonElement>(id).disabled = b;
  document.body.classList.toggle("busy", b);
}

function readPrompt(): string | null {
  state.prompt = $<HTMLTextAreaElement>("prompt").value.trim();
  if (!state.prompt) {
    toast("Say or type what you want first.", "error");
    $("prompt").focus();
    return null;
  }
  return state.prompt;
}

function showComposed(label: string, text: string) {
  $("composed").hidden = false;
  $("composed-label").textContent = label;
  $("composed-text").textContent = text;
}

// ---------------- process 1: [tool_5 translate] spoken_prompt -> prompt ----------------
let session: SpeechSession | null = null;
function startListening() {
  if (session) return;
  if (!speechSupported()) return;
  const ta = $<HTMLTextAreaElement>("prompt");
  $("mic").classList.add("listening");
  $("mic-status").textContent = "Listening… release to stop.";
  session = listen(
    (text) => (ta.value = text),
    (text) => {
      session = null;
      $("mic").classList.remove("listening");
      $("mic-status").textContent = text ? "Got it. Choose Generate or Search." : "Didn't catch that. Try again.";
      state.prompt = ta.value.trim();
    },
    (msg) => toast(msg, "error"),
  );
}
const stopListening = () => session?.stop();

if (!speechSupported()) {
  $<HTMLButtonElement>("mic").disabled = true;
  $("mic-status").textContent = "Speech recognition isn't available in this browser. Type your request (Chrome or Edge support speech).";
}
$("mic").addEventListener("pointerdown", (e) => { e.preventDefault(); startListening(); });
$("mic").addEventListener("pointerup", stopListening);
$("mic").addEventListener("pointerleave", stopListening);
window.addEventListener("keydown", (e) => {
  const typing = (e.target as HTMLElement).matches("textarea, input");
  if (e.code === "Space" && !typing && !e.repeat) { e.preventDefault(); startListening(); }
});
window.addEventListener("keyup", (e) => { if (e.code === "Space" && session) stopListening(); });
$("prompt").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); runGenerate(); }
});

// ---------------- environment_1 (categorical) ----------------
const ENV_LABEL: Record<Environment, string> = { forest: "🌲 Forest", beach: "🏖 Beach", desert: "🏜 Desert", city: "🏙 City", snow: "❄️ Snow", space: "🪐 Space", room: "🛋 Room" };
function renderEnv() {
  const el = $("env");
  el.innerHTML = "";
  for (const env of ENVIRONMENTS) {
    const b = document.createElement("button");
    b.textContent = ENV_LABEL[env];
    b.className = "chip" + (store.doc.environment === env ? " active" : "");
    b.setAttribute("role", "radio");
    b.setAttribute("aria-checked", String(store.doc.environment === env));
    b.onclick = () => store.setEnvironment(env);
    el.appendChild(b);
  }
}

// ---------------- gallery (images* / thumbnails*) with [human select] ----------------
function renderGallery<T extends { id: string }>(items: T[], src: (t: T) => string, caption: (t: T) => string, selectedId: string | undefined, onPick: (t: T) => void) {
  const g = $("gallery");
  g.innerHTML = "";
  for (const it of items) {
    const card = document.createElement("button");
    card.className = "card" + (it.id === selectedId ? " selected" : "");
    const img = document.createElement("img");
    img.src = src(it);
    img.alt = caption(it);
    img.loading = "lazy";
    const cap = document.createElement("span");
    cap.textContent = caption(it);
    card.append(img, cap);
    card.onclick = () => !state.busy && onPick(it);
    g.appendChild(card);
  }
}

function showResults(title: string, status: string, regenerate: boolean) {
  $("results").hidden = false;
  $("results-title").textContent = title;
  $("results-status").textContent = status;
  $("btn-regenerate").hidden = !regenerate;
}

function skeleton(n: number) {
  $("gallery").innerHTML = Array.from({ length: n }, () => '<div class="card skeleton"></div>').join("");
}

// ---------------- process 2: generate ----------------
async function runGenerate() {
  if (state.busy || !readPrompt()) return;
  const run = ++state.run;
  // [tool_1 compose]: prompt + environment (+ vr_scene) -> augmented_prompt
  state.augmentedPrompt = composeAugmentedPrompt(state.prompt, store.doc.environment, store.doc);
  showComposed("Image prompt (composed from your request and the environment)", state.augmentedPrompt);
  $("pipeline").hidden = true;
  state.image = null;
  await generateImages(run);
}

async function generateImages(run: number) {
  setBusy(true);
  showResults("Generated images", "Drawing 4 candidates… this can take a minute.", false);
  skeleton(4);
  try {
    // [model_1 generate]~: augmented_prompt -> images*
    const { images } = await api<{ images: GeneratedImage[] }>("/api/images", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ augmentedPrompt: state.augmentedPrompt }),
    });
    if (run !== state.run) return;
    state.images = images;
    showResults("Generated images", "Pick the image to turn into a 3D object.", true);
    renderGallery(images, (i) => svgUrl(i.svg), (i) => i.caption, undefined, selectImage);
  } catch (e) {
    if (run !== state.run) return;
    showResults("Generated images", "Generation failed: " + (e as Error).message, true);
    $("gallery").innerHTML = "";
  } finally {
    if (run === state.run) setBusy(false);
  }
}

$("btn-regenerate").onclick = () => {
  if (state.busy || !state.augmentedPrompt) return;
  generateImages(++state.run);
};

/** [tool_2 modify]: image_1 -> image_2 (background removed, PNG). */
async function cutout(svg: string): Promise<string> {
  const img = new Image();
  img.src = svgUrl(svg);
  await img.decode();
  const size = 512;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d")!;
  ctx.drawImage(img, 0, 0, size, size);
  const result = removeBackground(ctx.getImageData(0, 0, size, size));
  const out = document.createElement("canvas");
  out.width = result.width;
  out.height = result.height;
  out.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(result.data), result.width, result.height), 0, 0);
  return out.toDataURL("image/png");
}

async function selectImage(image: GeneratedImage) {
  // [human select]: images* -> image_1
  state.image = image;
  const run = ++state.run;
  renderGallery(state.images, (i) => svgUrl(i.svg), (i) => i.caption, image.id, selectImage);
  $("pipeline").hidden = false;
  $("pipeline").scrollIntoView({ behavior: "smooth", block: "nearest" });
  $<HTMLImageElement>("img-selected").src = svgUrl(image.svg);
  $<HTMLImageElement>("img-cutout").removeAttribute("src");
  try {
    state.imageCutout = await cutout(image.svg);
  } catch (e) {
    toast("Could not process the image: " + (e as Error).message, "error");
    return;
  }
  $<HTMLImageElement>("img-cutout").src = state.imageCutout;
  await imageTo3D(run);
}

async function imageTo3D(run: number) {
  if (!state.image) return;
  setBusy(true);
  $("btn-retry3d").hidden = true;
  const status = $("model-status");
  status.innerHTML = '<span class="spinner"></span><small>Building 3D model…</small>';
  try {
    // [model_2 generate]~: image_2 -> generated_model
    const { model } = await api<{ model: PrimitiveModel }>("/api/model3d", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ png: state.imageCutout, hint: state.image.caption || state.prompt }),
    });
    if (run !== state.run) return;
    state.generatedModel = model;
    status.innerHTML = `<small>✓ ${model.parts.length} parts</small>`;
    // [tool_3 compose]: generated_model + vr_scene -> genai_scene
    await composeIntoScene({ kind: "primitives", model }, model.name || state.prompt, "genai");
    $("btn-retry3d").hidden = false;
  } catch (e) {
    if (run !== state.run) return;
    status.innerHTML = "<small>✗ failed</small>";
    $("btn-retry3d").hidden = false;
    toast("3D generation failed: " + (e as Error).message, "error");
  } finally {
    if (run === state.run) setBusy(false);
  }
}
$("btn-retry3d").onclick = () => !state.busy && imageTo3D(++state.run);

// ---------------- process 3: retrieve ----------------
async function runSearch() {
  if (state.busy || !readPrompt()) return;
  const run = ++state.run;
  // [tool_1 compose]: prompt + environment -> search_query
  state.searchQuery = composeSearchQuery(state.prompt, store.doc.environment);
  showComposed("Library search query", state.searchQuery || "(empty)");
  $("pipeline").hidden = true;
  setBusy(true);
  showResults("3D library", "Searching…", false);
  skeleton(4);
  try {
    // [tool_4 execute]: search_query -> thumbnails*
    const { hits } = await api<{ hits: LibraryHit[] }>("/api/search?q=" + encodeURIComponent(state.searchQuery));
    if (run !== state.run) return;
    state.thumbnails = hits;
    showResults("3D library", hits.length ? "Pick a model to place in the scene." : "No models found. Try other words, or generate it with AI.", false);
    renderGallery(hits, (h) => h.thumbnail ?? "", (h) => h.name + (h.author ? ` — ${h.author}` : ""), undefined, selectThumbnail);
  } catch (e) {
    if (run !== state.run) return;
    showResults("3D library", "Search failed: " + (e as Error).message, false);
    $("gallery").innerHTML = "";
  } finally {
    if (run === state.run) setBusy(false);
  }
}

async function selectThumbnail(hit: LibraryHit) {
  // [human select]: thumbnails* -> thumbnail_1
  state.thumbnail = hit;
  const run = ++state.run;
  renderGallery(state.thumbnails, (h) => h.thumbnail ?? "", (h) => h.name, hit.id, selectThumbnail);
  setBusy(true);
  $("results-status").textContent = `Downloading “${hit.name}”…`;
  try {
    // [tool_4 execute]: thumbnail -> retrieved_model
    const { asset } = await api<{ asset: Asset }>(`/api/library/${hit.provider}/${encodeURIComponent(hit.id)}`);
    if (run !== state.run) return;
    // [tool_3 compose]: retrieved_model + vr_scene -> sketchfab_scene
    await composeIntoScene(asset, hit.name, "sketchfab");
    $("results-status").textContent = `Placed “${hit.name}”. Pick another to add more.`;
  } catch (e) {
    if (run !== state.run) return;
    $("results-status").textContent = "Download failed: " + (e as Error).message;
  } finally {
    if (run === state.run) setBusy(false);
  }
}

// ---------------- [tool_3 compose] and [human modify] ----------------
async function composeIntoScene(asset: Asset, name: string, source: "genai" | "sketchfab") {
  const { position, scale } = await viewer.placementFor(asset, source === "sketchfab" && asset.kind === "gltf" ? 1.5 : undefined);
  const obj = store.addObject(asset, name, source, position, scale);
  setTimeout(() => viewer.select(obj.id), 50);
  toast(`Added “${name}”. Move, rotate or scale it in the view.`);
}

let selectedId: string | null = null;
viewer.onSelect = (id) => {
  selectedId = id;
  $("edit-tools").hidden = !id;
  renderObjects();
};

function renderObjects() {
  const ul = $("objects");
  ul.innerHTML = "";
  if (!store.doc.objects.length) ul.innerHTML = '<li class="empty">The scene is empty.</li>';
  for (const o of store.doc.objects) {
    const li = document.createElement("li");
    li.className = o.id === selectedId ? "selected" : "";
    li.innerHTML = `<span class="badge ${o.source}">${o.source === "genai" ? "AI" : "Library"}</span><span></span>`;
    (li.lastChild as HTMLElement).textContent = o.name;
    li.onclick = () => viewer.select(o.id);
    ul.appendChild(li);
  }
  $<HTMLButtonElement>("btn-undo").disabled = !store.canUndo;
}

document.querySelectorAll<HTMLButtonElement>("[data-mode]").forEach((b) => {
  b.onclick = () => setMode(b.dataset.mode as "translate" | "rotate" | "scale");
});
function setMode(mode: "translate" | "rotate" | "scale") {
  viewer.setGizmoMode(mode);
  document.querySelectorAll<HTMLButtonElement>("[data-mode]").forEach((x) => x.classList.toggle("active", x.dataset.mode === mode));
}
$("btn-delete").onclick = () => selectedId && store.remove(selectedId);
$("btn-undo").onclick = () => store.undo();
window.addEventListener("keydown", (e) => {
  if ((e.target as HTMLElement).matches("textarea, input")) return;
  if ((e.ctrlKey || e.metaKey) && e.key === "z") { e.preventDefault(); store.undo(); return; }
  if (!selectedId) return;
  if (e.key === "w") setMode("translate");
  if (e.key === "e") setMode("rotate");
  if (e.key === "r") setMode("scale");
  if (e.key === "Delete" || e.key === "Backspace") store.remove(selectedId);
  if (e.key === "Escape") viewer.select(null);
});

$("btn-export").onclick = () => {
  const blob = new Blob([JSON.stringify(store.doc, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "vr_scene.json";
  a.click();
  URL.revokeObjectURL(a.href);
};
$<HTMLInputElement>("file-import").onchange = async (e) => {
  const f = (e.target as HTMLInputElement).files?.[0];
  if (!f) return;
  try {
    store.replace(parseSceneDoc(JSON.parse(await f.text())));
  } catch (err) {
    toast("Could not import: " + (err as Error).message, "error");
  }
};

$("btn-generate").onclick = runGenerate;
$("btn-search").onclick = runSearch;

store.onChange(() => {
  renderEnv();
  renderObjects();
});
renderEnv();
renderObjects();

api<{ libraryProvider: string }>("/api/config")
  .then((c) => ($("btn-search").title = c.libraryProvider === "sketchfab" ? "Search Sketchfab" : "Search the bundled 3D library"))
  .catch(() => toast("The API server is not running (npm run server).", "error"));
