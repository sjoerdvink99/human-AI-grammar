// tool_4 translate: language → audio with the browser's speech synthesis.
let muted = false;

export function setMuted(m: boolean) {
  muted = m;
  if (m) speechSynthesis.cancel();
}

/** Speak text. `interrupt` cancels whatever is being said (used for answers; alerts queue). */
export function speak(text: string, { interrupt = true, onEnd }: { interrupt?: boolean; onEnd?: () => void } = {}) {
  if (!('speechSynthesis' in window) || muted || !text) { onEnd?.(); return; }
  if (interrupt) speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.rate = 1.02;
  u.onend = () => onEnd?.();
  u.onerror = () => onEnd?.();
  speechSynthesis.speak(u);
}

export function stopSpeaking() {
  if ('speechSynthesis' in window) speechSynthesis.cancel();
}
