// Process 4 browser steps (tool_2 execute): reference playback of the selected region and
// recording the learner's performance in sync with it. Also the track mixer.
import type { Region } from "./api";

let stopWatch: (() => void) | null = null;

/** Watch video time until it reaches `end`; returns a cancel function. */
function watchUntil(video: HTMLVideoElement, end: number, onEnd: () => void): () => void {
  let raf = 0, done = false;
  const tick = () => {
    if (done) return;
    if (video.currentTime >= end || video.ended) { done = true; onEnd(); return; }
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  return () => { done = true; cancelAnimationFrame(raf); };
}

export function stopReference(): void { stopWatch?.(); stopWatch = null; }

/** reference_playback_1: play the video over the selected region (optionally looping). */
export async function playReference(video: HTMLVideoElement, r: Region, loop: boolean): Promise<void> {
  stopReference();
  video.currentTime = r.start;
  await video.play();
  const arm = () => {
    stopWatch = watchUntil(video, r.end, () => {
      if (loop) { video.currentTime = r.start; arm(); } else { video.pause(); stopWatch = null; }
    });
  };
  arm();
}

export interface RecordOptions {
  hearLesson: boolean;
  onCountdown: (n: number) => void;
  mixer: Mixer;
}

let activeStop: (() => void) | null = null;
export const stopRecording = () => activeStop?.();

/** performance_audio_1 -> recording_1: record the microphone while the region plays. */
export async function recordAlong(video: HTMLVideoElement, r: Region, o: RecordOptions): Promise<Blob> {
  stopReference();
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  });
  const wasMuted = video.muted;
  try {
    video.pause();
    video.currentTime = r.start;
    for (let n = 3; n > 0; n--) { o.onCountdown(n); await new Promise((res) => setTimeout(res, 800)); }
    o.onCountdown(0);
    o.mixer.suspend(!o.hearLesson);
    if (!o.hearLesson) video.muted = true;
    const rec = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const stopped = new Promise<void>((res) => { rec.onstop = () => res(); });
    await video.play();
    rec.start();
    await new Promise<void>((res) => {
      const cancel = watchUntil(video, r.end, res);
      activeStop = () => { cancel(); res(); };
    });
    video.pause();
    rec.stop();
    await stopped;
    return new Blob(chunks, { type: rec.mimeType || "audio/webm" });
  } finally {
    activeStop = null;
    video.muted = wasMuted;
    o.mixer.suspend(false);
    stream.getTracks().forEach((t) => t.stop());
  }
}

export type MixMode = "original" | "guitar" | "voice";

/** Lets the learner hear the original soundtrack or one separated track in sync with the video. */
export class Mixer {
  private tracks: Record<"guitar" | "voice", HTMLAudioElement>;
  private mode: MixMode = "original";
  private suspended = false;

  constructor(private video: HTMLVideoElement, guitarUrl: string, voiceUrl: string) {
    this.tracks = { guitar: new Audio(guitarUrl), voice: new Audio(voiceUrl) };
    const sync = () => this.sync();
    for (const ev of ["play", "pause", "seeked", "ratechange", "timeupdate"]) video.addEventListener(ev, sync);
  }

  setMode(m: MixMode): void { this.mode = m; this.sync(); }
  suspend(s: boolean): void { this.suspended = s; this.sync(); }

  private sync(): void {
    const v = this.video;
    for (const [name, el] of Object.entries(this.tracks)) {
      const on = !this.suspended && this.mode === name && !v.paused;
      if (!on) { if (!el.paused) el.pause(); continue; }
      if (Math.abs(el.currentTime - v.currentTime) > 0.15) el.currentTime = v.currentTime;
      el.playbackRate = v.playbackRate;
      if (el.paused) void el.play();
    }
    if (!this.suspended) v.muted = this.mode !== "original";
  }

  destroy(): void { Object.values(this.tracks).forEach((t) => { t.pause(); t.src = ""; }); }
}
