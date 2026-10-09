// Dialogue-control loop in the browser. Each step calls the tool_2 endpoint named after the
// design transformation; see README "Design → code".
import { SimulatedTracker, recordGaze } from "./tracker.js";
import { runCalibration } from "./calibration.js";
import { listen, asrAvailable } from "./asr.js";

const $ = (id) => document.getElementById(id);
const tracker = new SimulatedTracker();
$("trackerName").textContent = `Eye tracker: ${tracker.name()}`;

let S = null;            // session {id, photos, index, max_turns}
let mapping = null;      // gaze_mapping
let lang = "en-US";
let viewMs = 20000;
let lastUtterance = null;

// ---------- helpers ----------
function show(id) {
  document.querySelectorAll(".screen").forEach((s) => s.classList.toggle("active", s.id === id));
}
async function api(path, body, isForm = false) {
  const res = await fetch(`/api/session/${S.id}/${path}`, {
    method: "POST",
    headers: isForm || !body ? {} : { "Content-Type": "application/json" },
    body: isForm ? body : body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).detail || res.statusText);
  return res.json();
}
function status(text, cls = "") { const el = $("status"); el.textContent = text; el.className = `status ${cls}`; }
function controls(...btns) {
  const c = $("controls"); c.innerHTML = "";
  btns.forEach((b) => c.appendChild(b));
}
function button(label, onClick, big = false) {
  const b = document.createElement("button"); b.textContent = label; b.onclick = onClick;
  if (big) b.className = "big"; return b;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// model_2 output playback: server WAV if available, else browser speech synthesis.
function speak(u) {
  lastUtterance = u;
  $("speech").textContent = u.text;
  status("Speaking", "busy");
  return new Promise((resolve) => {
    if (u.audio) {
      const a = new Audio(u.audio);
      a.onended = resolve; a.onerror = () => synth(u.text).then(resolve);
      a.play().catch(() => synth(u.text).then(resolve));
    } else synth(u.text).then(resolve);
  }).then(() => status(""));
}
function synth(text) {
  return new Promise((resolve) => {
    if (!window.speechSynthesis) return resolve();
    const ut = new SpeechSynthesisUtterance(text); ut.lang = lang; ut.rate = 0.9;
    ut.onend = resolve; ut.onerror = resolve; speechSynthesis.speak(ut);
  });
}

// Runs a generative step with an explicit loading state and a "try again" path on failure.
async function generative(label, fn) {
  for (;;) {
    status(label, "busy"); controls();
    try { return await fn(); }
    catch (e) {
      status(`Something went wrong: ${e.message}`);
      await new Promise((r) => controls(button("Try again", r, true)));
    }
  }
}

// ---------- Process 1: visual exploration and attention detection ----------
async function calibrate() {
  show("calibration");
  $("calibHint").textContent = "Follow the dot with your eyes";
  await sleep(1500);
  $("calibHint").textContent = "";
  const samples = await runCalibration(tracker, $("dot"));          // [tool_1 extract]
  const res = await api("calibration", { samples });                // [tool_1 train]
  mapping = res.gaze_mapping;
  panelUpdate();
}

async function explore() {
  const sel = await api("select");                                  // [tool_2 select] -> photo
  show("stage");
  $("heatmapInset").style.display = "none";
  $("speech").textContent = ""; $("transcript").textContent = ""; controls();
  const img = $("photo");
  img.src = sel.photo.url;
  await img.decode().catch(() => {});
  status("Take your time to look at this photograph");
  const bar = $("viewBar"); bar.style.display = "block";
  const live = liveGazeDrawer();
  const rec = recordGaze(tracker, mapping, img, live);               // [tool_1 extract] gaze_samples
  const t0 = performance.now();
  while (performance.now() - t0 < viewMs) {
    bar.firstElementChild.style.width = `${((performance.now() - t0) / viewMs) * 100}%`;
    await sleep(100);
  }
  const samples = rec.stop();
  bar.style.display = "none"; live.clear();
  const att = await generative("One moment", () => api("attention", { samples })); // [tool_2 extract]+[translate]
  $("heatmap").src = att.heatmap;
  $("heatmapInset").style.display = "block";
  panelUpdate(att);
}

function liveGazeDrawer() {
  const cv = $("gazeLive"), ctx = cv.getContext("2d");
  const img = $("photo");
  const fn = (s) => {
    if ($("panel").hidden) return;
    const b = img.getBoundingClientRect(), w = cv.getBoundingClientRect();
    cv.width = w.width; cv.height = w.height;
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.fillStyle = "rgba(255,80,40,.7)";
    ctx.beginPath();
    ctx.arc(b.left - w.left + s.x * b.width, b.top - w.top + s.y * b.height, 10, 0, 7); ctx.fill();
  };
  fn.clear = () => ctx.clearRect(0, 0, cv.width, cv.height);
  return fn;
}

// ---------- Process 2: gaze-guided reminiscence conversation ----------
async function participantTurn() {
  // [human generate] user_speech -> [model_3 translate] user_text -> [tool_2 compose] dialogue
  $("transcript").textContent = "";
  let text, audio = null;
  if (asrAvailable) {
    status("I'm listening… take your time", "listening");
    let autoStop;
    const autoStopped = new Promise((r) => (autoStop = r));
    const session = await listen({ lang, onPartial: (t) => ($("transcript").textContent = t), onAutoStop: () => autoStop() });
    const done = new Promise((r) => controls(
      button("Repeat the question", () => synth(lastUtterance.text)),
      button("I'm finished", r, true)));
    await Promise.race([done, autoStopped]);
    ({ text, audio } = await session.stop());
    if (!text) {
      status("I didn't catch that. You can type your answer instead.");
      text = await typedAnswer();
    }
  } else {
    status("Speech recognition is not available in this browser — please type your answer.");
    text = await typedAnswer();
  }
  $("transcript").textContent = text;
  const fd = new FormData();
  fd.append("transcript", text);
  if (audio) fd.append("audio", audio, "speech.webm");
  const res = await generative("One moment", () => api("answer", fd, true));
  panelUpdate();
  return res;
}
function typedAnswer() {
  return new Promise((resolve) => {
    const ta = document.createElement("textarea"); ta.rows = 3;
    controls(ta, button("Send", () => resolve(ta.value.trim() || "(no answer)"), true));
    ta.focus();
  });
}

async function converse() {
  const summary = await generative("Looking at the photograph", () => api("summary"));
  await speak(summary);                                              // summary_audio
  const question = await generative("Thinking of a question", () => api("question"));
  await speak(question);                                             // question_audio
  let res = await participantTurn();                                 // user_text_1 -> dialogue
  while (res.turns_left > 0) {                                       // two-turn limit
    const reply = await generative("Thinking", () => api("followup"));
    await speak(reply);                                              // reply_audio
    res = await participantTurn();                                   // user_text_2 -> dialogue
  }
}

// ---------- Process 3: conclude and advance ----------
async function conclude() {
  $("transcript").textContent = "";
  const closing = await generative("Thinking", () => api("closing"));
  await speak(closing);                                              // closing_audio
  await sleep(1200);
  const adv = await api("advance");                                  // [tool_2 select] next_photo
  return adv;
}

// ---------- main loop: P1 -> P2 -> P3 -> P1 ... ----------
async function run() {
  for (;;) {
    await calibrate();
    await explore();
    await converse();
    const adv = await conclude();
    if (adv.finished) { tracker.stop(); show("done"); return; }
    S.index = adv.index;
  }
}

$("startBtn").onclick = async () => {
  lang = $("lang").value;
  viewMs = Number($("viewSeconds").value) * 1000;
  // ask for the microphone up front, from a user gesture
  try { (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach((t) => t.stop()); } catch {}
  const res = await fetch("/api/session", { method: "POST" });
  S = await res.json();
  tracker.start();
  run().catch((e) => { status(`Error: ${e.message}`); console.error(e); });
};

$("heatmapInset").onclick = () => $("heatmapInset").classList.toggle("enlarged");

// ---------- researcher panel ----------
document.addEventListener("keydown", (e) => {
  if (e.key.toLowerCase() === "d" && document.activeElement.tagName !== "TEXTAREA") {
    $("panel").hidden = !$("panel").hidden; panelUpdate();
  }
});
async function panelUpdate() {
  if ($("panel").hidden || !S) return;
  const data = await (await fetch(`/api/session/${S.id}`)).json();
  const r = data.rounds[data.rounds.length - 1] || {};
  const esc = (o) => JSON.stringify(o, null, 1).replace(/</g, "&lt;");
  $("panelBody").innerHTML = `
    <p>Session ${data.id} · photo ${data.index + 1}/${data.photos.length}</p>
    <p>gaze_mapping rmse: ${r.gaze_mapping ? r.gaze_mapping.rmse.toFixed(4) : "–"} · gaze_samples: ${(r.gaze_samples || []).length}</p>
    ${r.heatmap ? `<img src="/sessions/${data.id}/${r.heatmap.split("/").pop()}">` : ""}
    <h4>rois</h4><pre>${esc(r.rois || [])}</pre>
    <h4>dialogue</h4><pre>${esc(r.dialogue || [])}</pre>
    <h4>prompts</h4><pre>${esc(r.prompts || {})}</pre>`;
}
