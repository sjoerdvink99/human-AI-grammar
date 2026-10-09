// [tool_3 translate]: answer_1 -> spoken_answer_1, using the browser's speechSynthesis library.

export interface SpeakOptions { rate?: number; lang?: string }

export function speak(text: string, { rate = 1.1, lang = navigator.language || "en-US" }: SpeakOptions = {}): Promise<void> {
  return new Promise((resolve) => {
    if (!("speechSynthesis" in window)) return resolve();
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = rate;
    u.lang = lang;
    u.onend = () => resolve();
    u.onerror = () => resolve();
    window.speechSynthesis.speak(u);
  });
}

export function stopSpeaking() {
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
}

// Short non-speech cues so the wearer knows the state without looking.
let ctx: AudioContext | null = null;
export function earcon(kind: "capture" | "listening" | "working" | "error") {
  ctx ??= new AudioContext();
  const tones: Record<typeof kind, [number, number][]> = {
    capture: [[1200, 0.05]],
    listening: [[660, 0.08], [880, 0.08]],
    working: [[520, 0.06]],
    error: [[300, 0.15], [220, 0.2]],
  };
  let t = ctx.currentTime;
  for (const [freq, dur] of tones[kind]) {
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.15, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + dur);
    t += dur + 0.02;
  }
}
