// tool_4 translate: language → audio, with the browser's speech synthesis.
let rate = Number(localStorage.getItem("ttsRate") ?? 1);

export function setRate(r: number) {
  rate = r;
  localStorage.setItem("ttsRate", String(r));
}
export const getRate = () => rate;

export function speak(text: string): Promise<void> {
  return new Promise((resolve) => {
    if (!("speechSynthesis" in window) || !text) return resolve();
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = rate;
    u.onend = () => resolve();
    u.onerror = () => resolve();
    window.speechSynthesis.speak(u);
  });
}

export function stopSpeaking() {
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
}
