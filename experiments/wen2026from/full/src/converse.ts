// Process 2 — Converse with virtual companion.
// tool_2 = conversational AI service: speech recognition (browser) -> /api/converse -> speech synthesis (browser).
import { post } from "./api.ts";
import { state } from "./state.ts";
import type { VRSanctuary } from "./vr/sanctuary.ts";

type Listener = (status: ConversationStatus) => void;
export type ConversationStatus = "idle" | "listening" | "thinking" | "speaking" | "ended";

const SR: any = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
export const speechRecognitionSupported = !!SR;

export class Conversation {
  status: ConversationStatus = "idle";
  private recognizer: any;
  private transcript = "";
  private interim = "";
  private listeners: Listener[] = [];
  private disposeTrigger: () => void;

  constructor(private sanctuary: VRSanctuary, private onTurn: () => void) {
    // The controller trigger acts as push-to-talk.
    this.disposeTrigger = sanctuary.onTrigger(() => this.startListening(), () => this.stopListening());
  }

  onStatus(l: Listener) { this.listeners.push(l); }
  private set(s: ConversationStatus) { this.status = s; this.listeners.forEach((l) => l(s)); }

  // P2.2 [human specify] -> utterance_1 (speech captured while the trigger / talk button is held)
  startListening() {
    if (this.status !== "idle") return;
    if (!SR) return;
    window.speechSynthesis.cancel();
    this.transcript = "";
    this.interim = "";
    const r = new SR();
    r.lang = navigator.language || "en-US";
    r.continuous = true;
    r.interimResults = true;
    r.onresult = (e: any) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) this.transcript += e.results[i][0].transcript + " ";
        else interim += e.results[i][0].transcript;
      }
      this.interim = interim;
      this.sanctuary.captions.show((this.transcript + interim).trim() || "…", "You");
    };
    r.onerror = () => {};
    r.onend = () => {
      if (this.status === "listening") this.finishUtterance();
    };
    this.recognizer = r;
    r.start();
    this.set("listening");
    this.sanctuary.captions.show("Listening…", "You");
  }

  stopListening() {
    if (this.status !== "listening") return;
    // Let the recogniser flush its final result; onend calls finishUtterance.
    try { this.recognizer?.stop(); } catch { this.finishUtterance(); }
  }

  private finishUtterance() {
    const text = (this.transcript + " " + this.interim).trim();
    this.set("idle");
    if (text) void this.say(text);
    else this.sanctuary.captions.show("", "");
  }

  /** Send an utterance (spoken or typed) through tool_2 and speak the reply. */
  async say(utterance: string) {
    if (this.status === "ended" || this.status === "thinking") return;
    state.conversation.push({ speaker: "user", text: utterance });
    this.onTurn();
    this.sanctuary.captions.show(utterance, "You");
    this.set("thinking");
    try {
      // P2.1 [tool_2 generate]  vr_sanctuary_1 + utterance_1 -> reply_1
      const { reply } = await post<{ reply: string }>("/api/converse", {
        companion_id: this.sanctuary.companion.id,
        scene_spec: this.sanctuary.scene_spec,
        history: state.conversation.slice(0, -1),
        utterance,
      });
      if ((this.status as ConversationStatus) === "ended") return;
      state.conversation.push({ speaker: "companion", text: reply });
      this.onTurn();
      await this.speak(reply);
    } catch (e) {
      this.sanctuary.captions.show(`(${(e as Error).message})`, this.sanctuary.companion.name);
    } finally {
      if ((this.status as ConversationStatus) !== "ended") this.set("idle");
    }
  }

  private speak(text: string): Promise<void> {
    const c = this.sanctuary.companion;
    this.sanctuary.captions.show(text, c.name);
    this.set("speaking");
    return new Promise<void>((resolve) => {
      if (!("speechSynthesis" in window)) return resolve();
      const u = new SpeechSynthesisUtterance(text);
      u.voice = pickVoice(c.voice.prefer);
      u.pitch = c.voice.pitch;
      u.rate = c.voice.rate;
      u.onstart = () => this.sanctuary.avatar.setSpeaking(true);
      u.onboundary = () => this.sanctuary.avatar.pulseMouth();
      const done = () => { this.sanctuary.avatar.setSpeaking(false); resolve(); };
      u.onend = done;
      u.onerror = done;
      // Lower the ambience while the companion talks.
      this.sanctuary.ambient.setVolume(0.3);
      window.speechSynthesis.speak(u);
    }).then(() => { this.sanctuary.ambient.setVolume(0.55); });
  }

  end() {
    this.set("ended");
    try { this.recognizer?.abort(); } catch { /* ignore */ }
    window.speechSynthesis.cancel();
    this.sanctuary.avatar.setSpeaking(false);
    this.sanctuary.captions.show("", "");
    this.disposeTrigger();
  }
}

const FEMALE = /female|samantha|victoria|karen|zira|susan|serena|moira|tessa|fiona|allison|ava|joanna|kate|libby|sonia/i;
const MALE = /\bmale|daniel|alex|fred|david|mark|aaron|arthur|rishi|tom|oliver|guy|ryan|george/i;

function pickVoice(prefer: "female" | "male" | "any"): SpeechSynthesisVoice | null {
  const voices = window.speechSynthesis.getVoices();
  const lang = (navigator.language || "en").slice(0, 2);
  const local = voices.filter((v) => v.lang.toLowerCase().startsWith(lang));
  const pool = local.length ? local : voices;
  if (prefer === "female") return pool.find((v) => FEMALE.test(v.name) && !/\bmale/i.test(v.name)) ?? pool[0] ?? null;
  if (prefer === "male") return pool.find((v) => MALE.test(v.name) && !/female/i.test(v.name)) ?? pool[0] ?? null;
  return pool[0] ?? null;
}
if ("speechSynthesis" in window) window.speechSynthesis.getVoices();
