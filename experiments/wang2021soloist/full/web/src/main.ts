// tool_2: JavaScript web interface. Application state is named after the design's identifiers.
import {
  STAGE_COLORS, api, effectiveScore, fmtTime, mediaUrl, recordingUrl,
  type Attempt, type Match, type Note, type Region, type Stage, type Tutorial,
} from "./api";
import { describeErrors, renderFeedback } from "./feedback";
import { Mixer, playReference, recordAlong, stopRecording, stopReference, type MixMode } from "./practice";
import { renderProgress } from "./progress";
import { drawRoll } from "./roll";
import { Timeline } from "./timeline";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

interface State {
  tutorial: Tutorial | null;          // tutorial_1 / tutorial_2 (regions, reference_notes, attempts, region_stages)
  query_region: string | null;        // process 3
  matched_regions: Match[] | null;    // process 3
  selected_region: string | null;     // process 4
  target_notes: Note[];               // process 4
  feedback_attempt: string | null;    // attempt whose feedback_1 is shown
}
const state: State = {
  tutorial: null, query_region: null, matched_regions: null, selected_region: null,
  target_notes: [], feedback_attempt: null,
};
let timeline: Timeline | null = null;
let mixer: Mixer | null = null;
let pollTimer = 0;

// ------------------------------------------------------------------ routing
function show(view: "home" | "processing" | "tutorial") {
  for (const v of ["home", "processing", "tutorial"]) $(`view-${v}`).classList.toggle("hidden", v !== view);
}

async function route() {
  const id = location.hash.replace(/^#\/?t\//, "");
  clearTimeout(pollTimer);
  teardownTutorial();
  if (!location.hash.startsWith("#/t/") || !id) { show("home"); await renderHome(); return; }
  await loadTutorial(id);
}
window.addEventListener("hashchange", route);
$("btn-home").onclick = () => { location.hash = ""; };

// ------------------------------------------------------------------ home (choose video_1)
async function renderHome() {
  const list = $("tutorial-list");
  list.innerHTML = "<li class='muted'>Loading…</li>";
  const items = await api.list();
  list.innerHTML = items.length ? "" : "<li class='muted'>No tutorials yet.</li>";
  for (const t of items) {
    const li = document.createElement("li");
    li.innerHTML = `<span>${esc(t.title)}</span><span class="muted small">${t.status === "ready" ? fmtTime(t.duration ?? 0) : t.status}</span>`;
    li.onclick = () => { location.hash = `#/t/${t.id}`; };
    list.appendChild(li);
  }
}

$("upload-form").onsubmit = async (e) => {
  e.preventDefault();
  const file = $<HTMLInputElement>("upload-file").files?.[0];
  if (!file) return;
  const btn = (e.target as HTMLFormElement).querySelector("button")!;
  btn.disabled = true; btn.textContent = "Uploading…";
  try {
    const { id } = await api.create(file, $<HTMLInputElement>("upload-title").value);
    location.hash = `#/t/${id}`;
  } catch (err) { alert(`Upload failed: ${(err as Error).message}`); }
  finally { btn.disabled = false; btn.textContent = "Generate interactive tutorial"; }
};

// ------------------------------------------------------------------ process 1 progress
async function loadTutorial(id: string) {
  let t: Tutorial;
  try { t = await api.get(id); } catch { location.hash = ""; return; }
  if (t.status !== "ready") {
    show("processing");
    $("proc-title").textContent = t.status === "error" ? `Could not generate “${t.title}”` : `Generating “${t.title}”…`;
    $("proc-steps").innerHTML = t.steps.map((s) => `
      <li class="${s.state}"><span class="dot"></span><span>${esc(s.label)}</span>
      <span class="muted small">${s.provider ? `via ${esc(s.provider)}` : ""}${s.seconds != null ? ` · ${s.seconds}s` : ""}</span></li>`).join("");
    $("proc-error").classList.toggle("hidden", t.status !== "error");
    $("proc-error").textContent = t.error ?? "";
    if (t.status === "processing") pollTimer = window.setTimeout(() => loadTutorial(id), 1500);
    return;
  }
  state.tutorial = t;
  composeTutorial();
}

// ------------------------------------------------------------------ [tool_2 compose] -> tutorial_1
function composeTutorial() {
  const t = state.tutorial!;
  show("tutorial");
  $("tut-title").textContent = t.title;
  const video = $<HTMLVideoElement>("video");
  video.src = mediaUrl(t.id, "video");
  mixer = new Mixer(video, mediaUrl(t.id, "instrument.wav"), mediaUrl(t.id, "voice.wav"));
  document.querySelectorAll<HTMLInputElement>("input[name=mix]").forEach((r) => {
    r.checked = r.value === "original";
    r.onchange = () => mixer?.setMode(r.value as MixMode);
  });
  timeline = new Timeline(
    { wave: $("wave"), notes: $<HTMLCanvasElement>("notes-strip"), voice: $("voice-wave") },
    video, mediaUrl(t.id, "instrument.wav"), mediaUrl(t.id, "voice.wav"), t.reference_notes,
    { onRegionsEdited: saveRegions, onRegionClicked: (id) => selectRegion(id) },
  );
  timeline.setRegions(t.regions, t.region_stages);
  $("stage-legend").innerHTML = (Object.keys(STAGE_COLORS) as Stage[])
    .map((s) => `<span><i style="background:${STAGE_COLORS[s]}"></i>${s}</span>`).join("")
    + `<span><i style="background:rgba(124,58,237,.5)"></i>query</span><span><i style="background:rgba(250,204,21,.8)"></i>similar melody</span>`;
  renderRegionList();
  renderPractice();
  refreshProgress();
}

function teardownTutorial() {
  stopReference();
  timeline?.destroy(); timeline = null;
  mixer?.destroy(); mixer = null;
  Object.assign(state, { tutorial: null, query_region: null, matched_regions: null, selected_region: null,
    target_notes: [], feedback_attempt: null });
  const video = $<HTMLVideoElement>("video");
  video.pause(); video.removeAttribute("src"); video.load();
}

// ------------------------------------------------------------------ process 2: customize regions
let saveTimer = 0;
function saveRegions(regions: Region[]) {
  const t = state.tutorial!;
  // keep labels unique and readable for newly drawn regions
  let n = t.regions.length;
  for (const r of regions) if (!r.label) r.label = `Region ${++n}`;
  t.regions = regions;
  renderRegionList();
  $("save-state").textContent = "saving…";
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(async () => {
    try {
      const res = await api.putRegions(t.id, t.regions);
      t.regions = res.regions; t.region_stages = res.region_stages;
      $("save-state").textContent = `saved (v${res.regions_version})`;
      timeline?.setRegions(t.regions, t.region_stages);
      if (state.selected_region && !t.regions.some((r) => r.id === state.selected_region)) state.selected_region = null;
      if (state.query_region && !t.regions.some((r) => r.id === state.query_region)) clearMatches();
      renderRegionList();
      await renderPractice();
      refreshProgress();
    } catch (e) { $("save-state").textContent = `save failed: ${(e as Error).message}`; }
  }, 400);
}

function deleteRegion(id: string) {
  const t = state.tutorial!;
  saveRegions(t.regions.filter((r) => r.id !== id));
  timeline?.setRegions(t.regions, t.region_stages);
}

document.addEventListener("keydown", (e) => {
  const tag = (e.target as HTMLElement).tagName;
  if ((e.key === "Delete" || e.key === "Backspace") && state.selected_region && !["INPUT", "TEXTAREA"].includes(tag)
      && state.tutorial) {
    if (confirm("Delete the selected region?")) deleteRegion(state.selected_region);
  }
});

// ------------------------------------------------------------------ region list (regions_1 / matched_regions_view_1)
function renderRegionList() {
  const t = state.tutorial!;
  const ul = $("region-list");
  ul.innerHTML = "";
  const matchMap = new Map((state.matched_regions ?? []).map((m) => [m.region_id, m.similarity]));
  for (const r of t.regions) {
    const stage = t.region_stages[r.id] ?? "New";
    const nNotes = t.reference_notes.filter((n) => (n.start + n.end) / 2 >= r.start && (n.start + n.end) / 2 <= r.end).length;
    const li = document.createElement("li");
    const sim = matchMap.get(r.id);
    li.className = [
      r.id === state.selected_region ? "active" : "",
      r.id === state.query_region ? "query" : "",
      sim != null ? "matched" : state.query_region && r.id !== state.query_region ? "dim" : "",
    ].join(" ");
    li.innerHTML = `
      <div><b>${esc(r.label)}</b> ${sim != null ? `<span class="sim">${Math.round(sim * 100)}% similar</span>` : ""}
        <div class="meta">${fmtTime(r.start)}–${fmtTime(r.end)} · ${nNotes} notes ${r.origin === "user" ? "· drawn by you" : ""}</div></div>
      <div class="actions">
        <span class="badge" style="background:${STAGE_COLORS[stage]}">${stage}</span>
        <button class="small" data-a="play" title="Play">▶</button>
        <button class="small" data-a="similar" title="Find regions with a similar melody">Similar</button>
        <button class="small primary" data-a="practice">Practice</button>
        <button class="small ghost" data-a="delete" title="Delete region">✕</button>
      </div>`;
    li.querySelector<HTMLButtonElement>("[data-a=play]")!.onclick = () => timeline?.playRegion(r.id);
    li.querySelector<HTMLButtonElement>("[data-a=similar]")!.onclick = () => findSimilar(r.id);
    li.querySelector<HTMLButtonElement>("[data-a=practice]")!.onclick = () => selectRegion(r.id);
    li.querySelector<HTMLButtonElement>("[data-a=delete]")!.onclick = () => deleteRegion(r.id);
    ul.appendChild(li);
  }
  if (!t.regions.length) ul.innerHTML = "<li class='muted small'>No regions. Drag on the guitar waveform to draw one.</li>";
}

// ------------------------------------------------------------------ process 3: find similar musical regions
async function findSimilar(queryId: string) {
  const t = state.tutorial!;
  state.query_region = queryId;                                   // [human select]
  const threshold = +$<HTMLInputElement>("match-threshold").value;
  const transpose = $<HTMLInputElement>("match-transpose").checked;
  const res = await api.match(t.id, queryId, threshold, transpose);  // [tool_1 match]
  state.matched_regions = res.matched_regions;
  timeline?.setHighlight(queryId, res.matched_regions);           // [tool_2 translate]
  $("match-clear").classList.remove("hidden");
  renderRegionList();
}
function clearMatches() {
  state.query_region = null; state.matched_regions = null;
  timeline?.setHighlight(null);
  $("match-clear").classList.add("hidden");
  renderRegionList();
}
$("match-clear").onclick = clearMatches;
$<HTMLInputElement>("match-threshold").oninput = (e) => {
  $("match-threshold-val").textContent = `${Math.round(+(e.target as HTMLInputElement).value * 100)}%`;
};
for (const id of ["match-threshold", "match-transpose"]) {
  $(id).addEventListener("change", () => { if (state.query_region) findSimilar(state.query_region); });
}

// ------------------------------------------------------------------ process 4: rehearse and receive feedback
async function selectRegion(id: string) {
  state.selected_region = id;                                     // [human select]
  const attempts = state.tutorial!.attempts.filter((a) => a.region_id === id);
  state.feedback_attempt = attempts.at(-1)?.id ?? null;
  timeline?.setActive(id);
  renderRegionList();
  await renderPractice();
  refreshProgress();
}

const currentRegion = () => state.tutorial?.regions.find((r) => r.id === state.selected_region) ?? null;

async function renderPractice() {
  const t = state.tutorial!;
  const r = currentRegion();
  $("practice-empty").classList.toggle("hidden", !!r);
  $("practice-body").classList.toggle("hidden", !r);
  if (!r) return;
  $("practice-region-name").textContent = `${r.label} (${fmtTime(r.start)}–${fmtTime(r.end)})`;
  const stage = t.region_stages[r.id] ?? "New";
  const badge = $("practice-stage");
  badge.textContent = stage; badge.style.background = STAGE_COLORS[stage];
  const res = await api.targetNotes(t.id, r.id);                  // [tool_1 select] -> target_notes_1
  state.target_notes = res.target_notes;
  drawRoll($<HTMLCanvasElement>("target-roll"), {
    t0: 0, t1: r.end - r.start, axis: true,
    layers: [{ notes: state.target_notes, color: "#2f6fae", height: 0.9, label: true }],
  });
  renderAttempt();
}

$("btn-play-ref").onclick = () => {                                // [tool_2 execute] -> reference_playback_1
  const r = currentRegion();
  if (r) void playReference($<HTMLVideoElement>("video"), r, $<HTMLInputElement>("loop-ref").checked);
};

function setRecordStatus(text: string | null) {
  const el = $("record-status");
  el.classList.toggle("hidden", !text);
  el.textContent = text ?? "";
}

$("btn-record").onclick = async () => {                           // [human generate] + [tool_2 execute]
  const r = currentRegion();
  if (!r || !mixer) return;
  const recBtn = $<HTMLButtonElement>("btn-record");
  recBtn.disabled = true;
  $("btn-stop").classList.remove("hidden");
  let blob: Blob;
  try {
    blob = await recordAlong($<HTMLVideoElement>("video"), r, {
      hearLesson: $<HTMLInputElement>("hear-lesson").checked, mixer,
      onCountdown: (n) => setRecordStatus(n ? `Get ready… ${n}` : "● Recording — play along!"),
    });
  } catch (e) {
    setRecordStatus(`Could not record: ${(e as Error).message}`);
    recBtn.disabled = false; $("btn-stop").classList.add("hidden");
    return;
  }
  $("btn-stop").classList.add("hidden");
  const ext = blob.type.includes("mp4") ? "m4a" : blob.type.includes("ogg") ? "ogg" : "webm";
  await submitAttempt(blob, `attempt.${ext}`);
  recBtn.disabled = false;
};
$("btn-stop").onclick = () => stopRecording();
$("video").addEventListener("timeupdate", () => { if (state.feedback_attempt) drawFeedback(); });

$<HTMLInputElement>("upload-attempt").onchange = async (e) => {
  const f = (e.target as HTMLInputElement).files?.[0];
  if (f) await submitAttempt(f, f.name);
  (e.target as HTMLInputElement).value = "";
};

/** recording_1 -> [model_2 extract] -> [tool_1 translate] -> [tool_1 evaluate] -> [tool_1 assign] (server). */
async function submitAttempt(blob: Blob, filename: string) {
  const t = state.tutorial!;
  const r = currentRegion();
  if (!r) return;
  setRecordStatus("Detecting your notes (model_2) and comparing them with the reference…");
  try {
    const res = await api.attempt(t.id, r.id, blob, filename);
    t.attempts.push(res.attempt);
    t.region_stages = res.region_stages;
    state.feedback_attempt = res.attempt.id;
    setRecordStatus(null);
    afterScoreChange();
  } catch (e) {
    setRecordStatus(`Analysis failed: ${(e as Error).message}`);
  }
}

function afterScoreChange() {
  const t = state.tutorial!;
  timeline?.setRegions(t.regions, t.region_stages);
  renderRegionList();
  const stage = t.region_stages[state.selected_region ?? ""] ?? "New";
  $("practice-stage").textContent = stage; $("practice-stage").style.background = STAGE_COLORS[stage];
  renderAttempt();
  refreshProgress();
}

const currentAttempt = (): Attempt | null =>
  state.tutorial?.attempts.find((a) => a.id === state.feedback_attempt) ?? null;

function drawFeedback() {
  const a = currentAttempt(), r = currentRegion();
  if (!a || !r) return;
  const audio = $<HTMLAudioElement>("attempt-audio");
  const cursor = !audio.paused ? audio.currentTime + a.offset : null;
  renderFeedback($<HTMLCanvasElement>("feedback-roll"), a, r.end - r.start, cursor);
}

// [tool_2 compose] -> feedback_1 (+ score_1, error_intervals_1)
function renderAttempt() {
  const a = currentAttempt();
  const r = currentRegion();
  $("feedback").classList.toggle("hidden", !a || !r);
  if (!a || !r) return;
  const score = effectiveScore(a);
  $("score").textContent = score == null ? "—" : `${Math.round(score)}%`;
  $("score-kind").textContent = a.override_score != null
    ? `your score (automatic: ${a.auto_score ?? "—"}%)` : `automatic · pitch by ${a.provider}`;
  $("error-summary").textContent = a.message ?? describeErrors(a);
  $("override-reset").classList.toggle("hidden", a.override_score == null);
  $<HTMLInputElement>("override-input").value = score == null ? "" : String(Math.round(score));
  const audio = $<HTMLAudioElement>("attempt-audio");
  const src = recordingUrl(state.tutorial!.id, a.id);
  if (!audio.src.endsWith(src)) audio.src = src;
  audio.ontimeupdate = drawFeedback;
  drawFeedback();
  const mine = state.tutorial!.attempts.filter((x) => x.region_id === r.id);
  const hist = $("attempt-history");
  hist.innerHTML = mine.length > 1 ? "<span class='small muted'>Attempts:</span>" : "";
  if (mine.length > 1) mine.forEach((x, i) => {
    const b = document.createElement("button");
    b.className = `small ${x.id === a.id ? "current" : ""}`;
    const s = effectiveScore(x);
    b.textContent = `#${i + 1} · ${s == null ? "—" : Math.round(s) + "%"}`;
    b.onclick = () => { state.feedback_attempt = x.id; renderAttempt(); };
    hist.appendChild(b);
  });
}

// ------------------------------------------------------------------ process 5: override performance score
$("override-form").onsubmit = async (e) => {
  e.preventDefault();
  const a = currentAttempt();
  if (!a) return;
  const v = Math.max(0, Math.min(100, +$<HTMLInputElement>("override-input").value));
  await applyOverride(a, v);
};
$("override-reset").onclick = async () => { const a = currentAttempt(); if (a) await applyOverride(a, null); };

async function applyOverride(a: Attempt, score: number | null) {
  const t = state.tutorial!;
  const res = await api.overrideScore(t.id, a.id, score);        // [human modify] -> score_2, [tool_1 assign]
  Object.assign(a, res.attempt);
  t.region_stages = res.region_stages;                            // region_stages_2
  afterScoreChange();                                             // [tool_2 translate] -> progress_view_2
}

// ------------------------------------------------------------------ [tool_2 translate] -> progress_view
function refreshProgress() {
  const t = state.tutorial;
  if (!t) return;
  const r = currentRegion();
  $("progress-attempts-title").textContent = r ? `Attempts on ${r.label}` : "Attempts on the practice region";
  renderProgress($<HTMLCanvasElement>("progress-regions"), $<HTMLCanvasElement>("progress-attempts"),
    t.regions, t.attempts, t.region_stages, state.selected_region);
}

// ------------------------------------------------------------------ util / boot
function esc(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

api.config().then((c) => { $("provider").textContent = `models: ${c.provider}${c.fallback ? " (dsp fallback)" : ""}`; })
  .catch(() => { $("provider").textContent = "server offline"; });
route();
