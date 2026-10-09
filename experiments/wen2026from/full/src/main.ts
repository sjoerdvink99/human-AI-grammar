// Process 1 (Create personalised sanctuary) UI + orchestration, and the entry into process 2.
import { post } from "./api.ts";
import { state, type SanctuaryState } from "./state.ts";
import { COMPANIONS, getCompanion } from "../shared/companions.ts";
import type { CompanionChoice, SceneSpec, SoundPrompt, Soundscape } from "../shared/types.ts";
import {
  composeSanctuary, cubemapFaceCanvases, translateSkyboxToCubemap, translateSoundscapeToSoundwave,
} from "./vr/sanctuary.ts";
import { Conversation, speechRecognitionSupported } from "./converse.ts";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const el = (tag: string, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

// ───────────────────────── Companion Manager dialogue (P1.1–P1.6) ─────────────────────────

type Phase = "support_need" | "environment_preference" | "sound_preference" | "companion_preference" | "done";
let phase: Phase = "support_need";
const chatLog = $("chat-log");
const chatInput = $<HTMLTextAreaElement>("chat-input");
const chatSend = $<HTMLButtonElement>("chat-send");

function addMsg(who: "manager" | "user", text: string, extra = "") {
  const m = el("div", `msg ${who} ${extra}`);
  m.append(el("span", "tag", who === "manager" ? "Companion Manager" : "You"), document.createTextNode(text));
  chatLog.append(m);
  chatLog.scrollTop = chatLog.scrollHeight;
  return m;
}

function setInputEnabled(on: boolean, placeholder?: string) {
  chatInput.disabled = !on;
  chatSend.disabled = !on;
  if (placeholder) chatInput.placeholder = placeholder;
  if (on) chatInput.focus();
}

/** Run a generative Manager step with an explicit loading state and retry on failure. */
async function managerStep(run: () => Promise<string>, nextPhase: Phase, placeholder: string) {
  setInputEnabled(false);
  const pending = addMsg("manager", "…thinking", "pending");
  try {
    const question = await run();
    pending.remove();
    addMsg("manager", question);
    phase = nextPhase;
    setInputEnabled(true, placeholder);
  } catch (e) {
    pending.remove();
    const m = addMsg("manager", `Something went wrong: ${(e as Error).message}`, "error");
    const retry = el("button", "", "Try again");
    retry.style.marginTop = "6px";
    retry.onclick = () => { m.remove(); void managerStep(run, nextPhase, placeholder); };
    m.append(document.createElement("br"), retry);
  }
}

addMsg("manager", "Hello. I'm here to help you build a quiet place of your own. What's weighing on you, or what kind of support do you need right now?");

$("chat-form").addEventListener("submit", (ev) => {
  ev.preventDefault();
  const text = chatInput.value.trim();
  if (!text || chatInput.disabled) return;
  chatInput.value = "";
  addMsg("user", text);
  handleAnswer(text);
});
chatInput.addEventListener("keydown", (ev) => {
  if (ev.key === "Enter" && !ev.shiftKey) { ev.preventDefault(); $<HTMLFormElement>("chat-form").requestSubmit(); }
});

function handleAnswer(text: string) {
  switch (phase) {
    case "support_need":
      state.support_need = text; // (support_need_1)
      // P1.1 [model_1 generate]~ -> environment_question_1
      void managerStep(async () => {
        const r = await post<{ environment_question: string }>("/api/environment-question", { support_need: state.support_need });
        return (state.environment_question = r.environment_question);
      }, "environment_preference", "Describe the surroundings you'd like…");
      break;
    case "environment_preference":
      state.environment_preference = text; // P1.2 [human specify]
      // P1.3 [model_1 generate]~ -> sound_question_1
      void managerStep(async () => {
        const r = await post<{ sound_question: string }>("/api/sound-question", {
          support_need: state.support_need, environment_preference: state.environment_preference,
        });
        return (state.sound_question = r.sound_question);
      }, "sound_preference", "Which sounds would you like to hear…");
      break;
    case "sound_preference":
      state.sound_preference = text; // P1.4 [human specify]
      // P1.5 [model_1 generate]~ -> companion_question_1
      void managerStep(async () => {
        const r = await post<{ companion_question: string }>("/api/companion-question", {
          support_need: state.support_need, environment_preference: state.environment_preference, sound_preference: state.sound_preference,
        });
        return (state.companion_question = r.companion_question);
      }, "companion_preference", "Describe the companion you'd like…");
      break;
    case "companion_preference":
      state.companion_preference = text; // P1.6 [human specify]
      phase = "done";
      setInputEnabled(false, "Your sanctuary is being prepared.");
      addMsg("manager", "Thank you. I'm handing your wishes to my assistants now — you can watch your sanctuary take shape on the right.");
      $("pipeline-hint").textContent = "The Companion Manager coordinates the specialised assistants and generation services below.";
      void runPipeline();
      break;
  }
}

// ───────────────────────── Generation pipeline (P1.7–P1.15) ─────────────────────────

type Key = "scene_spec" | "skybox_prompt" | "sound_prompt" | "companion_choice" | "skybox_hdr" | "skybox_cubemap" | "soundscape" | "soundwave" | "vr_sanctuary";
interface Step {
  key: Key;
  actor: string;
  title: string;
  deps: Key[];
  regenerable?: boolean;
  run(): Promise<void>;
  render(body: HTMLElement): void;
}

const S = state as Required<SanctuaryState>;

const steps: Step[] = [
  {
    key: "scene_spec", actor: "model_1 compose", title: "Companion Manager combines your answers", deps: [], regenerable: true,
    async run() {
      const r = await post<{ scene_spec: SceneSpec }>("/api/scene-spec", {
        support_need: S.support_need, environment_preference: S.environment_preference,
        sound_preference: S.sound_preference, companion_preference: S.companion_preference,
      });
      state.scene_spec = r.scene_spec;
    },
    render(b) {
      const s = S.scene_spec;
      const dl = el("dl", "spec");
      const row = (k: string, v: string | Node) => { dl.append(el("dt", "", k)); const dd = el("dd"); dd.append(v); dl.append(dd); };
      const sw = el("span", "swatches");
      s.environment.colour_palette.forEach((c) => { const x = el("span"); x.style.background = c; x.title = c; sw.append(x); });
      row("Title", s.title);
      row("Need", s.emotional_need);
      row("Mood", s.mood);
      row("Setting", `${s.environment.setting} · ${s.environment.time_of_day} · ${s.environment.weather}`);
      row("Elements", s.environment.key_elements.join(", "));
      row("Palette", sw);
      row("Sounds", `${s.soundscape.description} (${s.soundscape.elements.join(", ")})`);
      row("Companion", `${s.companion.role}; ${s.companion.personality}; looks ${s.companion.appearance}; voice ${s.companion.voice}`);
      b.append(dl);
    },
  },
  {
    key: "skybox_prompt", actor: "model_2 expand", title: "Environment assistant writes the 360° image prompt", deps: ["scene_spec"], regenerable: true,
    async run() {
      state.skybox_prompt = (await post<{ skybox_prompt: string }>("/api/skybox-prompt", { scene_spec: S.scene_spec })).skybox_prompt;
    },
    render(b) { b.textContent = S.skybox_prompt; },
  },
  {
    key: "sound_prompt", actor: "model_3 expand", title: "Sound assistant writes the soundscape prompt", deps: ["skybox_prompt"], regenerable: true,
    async run() {
      state.sound_prompt = (await post<{ sound_prompt: SoundPrompt }>("/api/sound-prompt", {
        scene_spec: S.scene_spec, skybox_prompt: S.skybox_prompt,
      })).sound_prompt;
    },
    render(b) {
      const p = S.sound_prompt;
      b.append(el("div", "", `${p.description} — mood: ${p.mood}, intensity ${Math.round(p.overall_intensity * 100)}%`));
      const t = el("table", "layers");
      p.layers.forEach((l) => {
        const tr = el("tr");
        tr.append(el("td", "", l.source), el("td", "", l.character));
        const td = el("td"); td.style.width = "90px";
        const bar = el("div", "bar"); bar.style.width = `${Math.round(l.prominence * 100)}%`;
        td.append(bar); tr.append(td); t.append(tr);
      });
      b.append(t);
    },
  },
  {
    key: "companion_choice", actor: "model_4 select", title: "Companion assistant picks a character", deps: ["sound_prompt"], regenerable: true,
    async run() {
      state.companion_choice = (await post<{ companion_choice: CompanionChoice }>("/api/companion-choice", {
        scene_spec: S.scene_spec, skybox_prompt: S.skybox_prompt, sound_prompt: S.sound_prompt,
      })).companion_choice;
    },
    render(b) {
      const c = getCompanion(S.companion_choice.companion_id)!;
      const wrap = el("div", "companion-card");
      const dot = el("div", "companion-dot");
      dot.style.background = c.appearance.top;
      dot.style.borderColor = c.appearance.skin;
      const txt = el("div");
      txt.append(el("strong", "", c.name), el("div", "", c.summary), el("div", "hint", `Why: ${S.companion_choice.reason}`));
      wrap.append(dot, txt);
      b.append(wrap);
      const others = el("div", "hint", `Chosen from ${COMPANIONS.length} predefined characters: ${COMPANIONS.map((x) => x.name).join(", ")}.`);
      b.append(others);
    },
  },
  {
    key: "skybox_hdr", actor: "model_5 generate", title: "Text-to-image model paints the 360° panorama", deps: ["companion_choice"], regenerable: true,
    async run() {
      state.skybox_hdr = (await post<{ skybox_hdr: string }>("/api/skybox", { skybox_prompt: S.skybox_prompt })).skybox_hdr;
    },
    render(b) {
      const img = el("img", "pano") as HTMLImageElement;
      img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(S.skybox_hdr);
      img.alt = "Generated 360° panorama";
      b.append(img);
    },
  },
  {
    key: "skybox_cubemap", actor: "tool_1 translate", title: "VR engine converts the panorama to a cubemap", deps: ["skybox_hdr"],
    async run() {
      state.skybox_cubemap?.dispose();
      state.skybox_cubemap = await translateSkyboxToCubemap(S.skybox_hdr);
    },
    render(b) {
      const faces = el("div", "faces");
      const names = ["+X", "−X", "+Y", "−Y", "+Z", "−Z"];
      cubemapFaceCanvases(S.skybox_cubemap).forEach((c, i) => {
        const f = el("figure"); f.append(c, el("figcaption", "", names[i])); faces.append(f);
      });
      b.append(faces);
    },
  },
  {
    key: "soundscape", actor: "model_6 generate", title: "Sound generation model creates the ambience", deps: ["companion_choice"], regenerable: true,
    async run() {
      state.soundscape = (await post<{ soundscape: Soundscape }>("/api/soundscape", { sound_prompt: S.sound_prompt })).soundscape;
    },
    render(b) {
      const a = el("audio") as HTMLAudioElement;
      a.controls = true; a.loop = true; a.src = S.soundscape.url; a.style.width = "100%";
      b.append(a, el("div", "hint", `${S.soundscape.recipe.title} — ${S.soundscape.recipe.layers.map((l) => l.kind).join(" + ")}, ${S.soundscape.duration_s}s seamless loop`));
    },
  },
  {
    key: "soundwave", actor: "tool_1 translate", title: "VR engine imports the clip as a scene audio asset", deps: ["soundscape"],
    async run() { state.soundwave = await translateSoundscapeToSoundwave(S.soundscape.url); },
    render(b) {
      const c = el("canvas", "wave") as HTMLCanvasElement;
      c.width = 600; c.height = 48;
      const ctx = c.getContext("2d")!;
      const data = S.soundwave.getChannelData(0);
      const step = Math.floor(data.length / c.width);
      ctx.fillStyle = "#c4703f";
      for (let x = 0; x < c.width; x++) {
        let m = 0;
        for (let j = 0; j < step; j++) m = Math.max(m, Math.abs(data[x * step + j]));
        ctx.fillRect(x, 24 - m * 22, 1, Math.max(1, m * 44));
      }
      b.append(c, el("div", "hint", `${S.soundwave.duration.toFixed(1)} s · ${S.soundwave.sampleRate} Hz · looping ambient source`));
    },
  },
  {
    key: "vr_sanctuary", actor: "tool_1 compose", title: "VR engine assembles your sanctuary", deps: ["skybox_cubemap", "soundwave"],
    async run() {
      state.vr_sanctuary?.unmount();
      state.vr_sanctuary = composeSanctuary({
        skybox_cubemap: S.skybox_cubemap, soundwave: S.soundwave,
        companion_id: S.companion_choice.companion_id, scene_spec: S.scene_spec,
      });
    },
    render(b) {
      b.textContent = `“${S.scene_spec.title}” is ready, with ${getCompanion(S.companion_choice.companion_id)!.name} waiting for you.`;
    },
  },
];

const cards = $("cards");
const cardEls = new Map<Key, HTMLElement>();
const running = new Set<Key>();
const failed = new Map<Key, string>();
const has = (k: Key) => state[k] !== undefined;

function descendants(k: Key): Key[] {
  const out = new Set<Key>();
  const visit = (x: Key) => steps.filter((s) => s.deps.includes(x)).forEach((s) => { if (!out.has(s.key)) { out.add(s.key); visit(s.key); } });
  visit(k);
  return [...out];
}

function renderCard(s: Step) {
  let card = cardEls.get(s.key);
  if (!card) { card = el("div", "card"); cardEls.set(s.key, card); cards.append(card); }
  const status = running.has(s.key) ? "running" : failed.has(s.key) ? "error" : has(s.key) ? "done" : "pending";
  card.className = `card ${status}`;
  card.innerHTML = "";
  const h = el("header");
  h.append(el("span", "actor", s.actor), el("span", "title", s.title),
    el("span", "status", { running: "generating…", error: "failed", done: "✓ " + s.key + "_1", pending: "waiting" }[status]));
  const body = el("div", "body");
  if (status === "done") { try { s.render(body); } catch (e) { body.textContent = String(e); } }
  if (status === "error") body.textContent = failed.get(s.key)!;
  card.append(h, body);
  const actions = el("div", "actions");
  if (status === "error") {
    const b = el("button", "", "Retry");
    b.onclick = () => { failed.delete(s.key); void runPipeline(); };
    actions.append(b);
  }
  if (status === "done" && s.regenerable && running.size === 0) {
    const b = el("button", "", "↻ Regenerate");
    b.title = "Generate this step again (downstream steps will be redone)";
    b.onclick = () => regenerate(s.key);
    actions.append(b);
  }
  if (actions.childElementCount) card.append(actions);
}

function renderAll() {
  steps.forEach(renderCard);
  ($("enter-btn") as HTMLButtonElement).disabled = !has("vr_sanctuary") || running.size > 0;
}

function regenerate(k: Key) {
  if (k === "vr_sanctuary" || descendants(k).includes("vr_sanctuary")) { state.vr_sanctuary?.unmount(); }
  for (const d of [k, ...descendants(k)]) {
    if (d === "skybox_cubemap") state.skybox_cubemap?.dispose();
    delete state[d];
    failed.delete(d);
  }
  void runPipeline();
}

let pipelineActive: Promise<void> | null = null;
/** Run every step whose inputs are ready and whose output is missing; independent branches run concurrently. */
function runPipeline(): Promise<void> {
  if (pipelineActive) return pipelineActive;
  pipelineActive = (async () => {
    const inflight = new Map<Key, Promise<void>>();
    for (;;) {
      const ready = steps.filter((s) => !has(s.key) && !running.has(s.key) && !failed.has(s.key) && s.deps.every(has));
      for (const s of ready) {
        running.add(s.key);
        inflight.set(s.key, s.run().catch((e) => { failed.set(s.key, (e as Error).message); }).finally(() => {
          running.delete(s.key); inflight.delete(s.key); renderAll();
        }));
      }
      renderAll();
      if (inflight.size === 0) break;
      await Promise.race(inflight.values());
    }
  })().finally(() => { pipelineActive = null; renderAll(); });
  return pipelineActive;
}

// ───────────────────────── Process 2: Converse with virtual companion ─────────────────────────

let conversation: Conversation | undefined;
const convLog = $("conv-log");
const talkBtn = $<HTMLButtonElement>("talk-btn");
const convStatus = $("conv-status");

function renderConversation() {
  convLog.innerHTML = "";
  for (const t of state.conversation) {
    const name = t.speaker === "user" ? "You" : getCompanion(S.companion_choice.companion_id)!.name;
    convLog.append(el("div", t.speaker === "user" ? "u" : "c", `${name}: ${t.text}`));
  }
  convLog.scrollTop = convLog.scrollHeight;
}

$("enter-btn").addEventListener("click", () => {
  const sanctuary = state.vr_sanctuary;
  if (!sanctuary) return;
  $("create").hidden = true;
  $("vr-view").hidden = false;
  $("vr-title").textContent = `${S.scene_spec.title} · with ${sanctuary.companion.name}`;
  sanctuary.mount($("vr-canvas"), $("vr-button-host"));
  conversation = new Conversation(sanctuary, renderConversation);
  conversation.onStatus((s) => {
    talkBtn.classList.toggle("active", s === "listening");
    talkBtn.disabled = s === "thinking" || s === "speaking" || s === "ended";
    convStatus.textContent = {
      idle: speechRecognitionSupported ? "Hold the talk button, Space, or the controller trigger, and speak." : "Speech recognition isn't available in this browser — type instead.",
      listening: "Listening… release to send.",
      thinking: `${sanctuary.companion.name} is thinking…`,
      speaking: `${sanctuary.companion.name} is speaking…`,
      ended: "Conversation ended. You can stay and enjoy the sanctuary, or leave.",
    }[s];
  });
  if (!speechRecognitionSupported) { talkBtn.disabled = true; convStatus.textContent = "Speech recognition isn't available in this browser — type instead."; }
  ($("end-btn") as HTMLButtonElement).disabled = false;
  ($("type-input") as HTMLInputElement).disabled = false;
  renderConversation();
});

talkBtn.addEventListener("pointerdown", () => conversation?.startListening());
talkBtn.addEventListener("pointerup", () => conversation?.stopListening());
talkBtn.addEventListener("pointerleave", () => conversation?.stopListening());
window.addEventListener("keydown", (e) => {
  if (e.code === "Space" && !e.repeat && !$("vr-view").hidden && document.activeElement?.tagName !== "INPUT") {
    e.preventDefault(); conversation?.startListening();
  }
});
window.addEventListener("keyup", (e) => {
  if (e.code === "Space" && !$("vr-view").hidden && document.activeElement?.tagName !== "INPUT") conversation?.stopListening();
});
$("type-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const input = $<HTMLInputElement>("type-input");
  const text = input.value.trim();
  if (!text || !conversation || conversation.status !== "idle") return;
  input.value = "";
  void conversation.say(text);
});
$("end-btn").addEventListener("click", () => {
  conversation?.end();
  ($("end-btn") as HTMLButtonElement).disabled = true;
  ($("type-input") as HTMLInputElement).disabled = true;
});
$("exit-btn").addEventListener("click", () => {
  conversation?.end();
  conversation = undefined;
  state.vr_sanctuary?.unmount();
  $("vr-view").hidden = true;
  $("create").hidden = false;
});
