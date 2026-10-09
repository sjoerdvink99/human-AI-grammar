// Microphone capture (utterances) and [tool_3 translate]: speech transcription service.
// Transcription uses the browser's Web Speech API (a cloud transcription service in Chrome / Edge / Safari).
// Where it is unavailable the demonstrator types the line instead.
import type { Figurine, Transcript, Utterance } from "../../shared/types.ts";

const SR: any = typeof window !== "undefined" ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition : null;
export const transcriptionAvailable = !!SR;

interface Active {
  utterance: Utterance;
  recorder: MediaRecorder | null;
  chunks: Blob[];
  stream: MediaStream | null;
  recognition: any;
  text: Promise<string>;
}

let active: Active | null = null;
const pending = new Map<string, Promise<string>>();

/** Push-to-talk start: records audio and starts the transcription service for this utterance. */
export async function startUtterance(speaker: Figurine, t: number): Promise<void> {
  if (active) return;
  const utterance: Utterance = { id: crypto.randomUUID(), t, speaker };
  let stream: MediaStream | null = null;
  let recorder: MediaRecorder | null = null;
  const chunks: Blob[] = [];
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    recorder = new MediaRecorder(stream);
    recorder.ondataavailable = (e) => chunks.push(e.data);
    recorder.start();
  } catch {
    /* no microphone permission: transcription may still work, audio is just not kept */
  }
  let recognition: any = null;
  let text: Promise<string> = Promise.resolve("");
  if (SR) {
    recognition = new SR();
    recognition.lang = navigator.language || "en-US";
    recognition.interimResults = false;
    recognition.continuous = true;
    text = new Promise((resolve) => {
      const parts: string[] = [];
      recognition.onresult = (e: any) => {
        for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) parts.push(e.results[i][0].transcript);
      };
      recognition.onend = () => resolve(parts.join(" ").trim());
      recognition.onerror = () => resolve(parts.join(" ").trim());
    });
    try { recognition.start(); } catch { /* already started */ }
  }
  active = { utterance, recorder, chunks, stream, recognition, text };
}

/** Push-to-talk end: returns the recorded utterance; its transcript is fetched with `transcribe`. */
export async function stopUtterance(): Promise<Utterance | null> {
  const a = active;
  active = null;
  if (!a) return null;
  try { a.recognition?.stop(); } catch { /* ignore */ }
  if (a.recorder && a.recorder.state !== "inactive") {
    await new Promise<void>((res) => {
      a.recorder!.onstop = () => res();
      a.recorder!.stop();
    });
    a.utterance.audioUrl = URL.createObjectURL(new Blob(a.chunks, { type: a.recorder.mimeType || "audio/webm" }));
  }
  a.stream?.getTracks().forEach((tr) => tr.stop());
  pending.set(a.utterance.id, a.text);
  return a.utterance;
}

export function typedUtterance(speaker: Figurine, t: number, text: string): Utterance {
  return { id: crypto.randomUUID(), t, speaker, liveText: text, typed: true };
}

/** [tool_3 translate]: utterances → transcripts. */
export async function transcribe(utterances: Utterance[]): Promise<Transcript[]> {
  return Promise.all(
    utterances.map(async (u) => {
      const text = u.typed ? u.liveText ?? "" : await withTimeout(pending.get(u.id) ?? Promise.resolve(u.liveText ?? ""), 8000, "");
      return { utteranceId: u.id, t: u.t, speaker: u.speaker, text: text.trim() };
    }),
  );
}

function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([p, new Promise<T>((r) => setTimeout(() => r(fallback), ms))]);
}

/** Robot speech output used by the simulated robot platform. */
export function speak(text: string): Promise<void> {
  return new Promise((resolve) => {
    const synth = typeof window !== "undefined" ? window.speechSynthesis : undefined;
    const fallback = setTimeout(resolve, 600 + text.length * 60);
    if (!synth) return;
    const u = new SpeechSynthesisUtterance(text);
    u.onend = () => { clearTimeout(fallback); resolve(); };
    u.onerror = () => { clearTimeout(fallback); resolve(); };
    synth.speak(u);
  });
}
