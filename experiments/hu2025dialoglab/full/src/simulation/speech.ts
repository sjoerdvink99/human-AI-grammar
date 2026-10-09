// tool_3: speech synthesis via the browser Web Speech API.
import type { Participant } from '../types';
import { estimateDurationMs, type SpeakPort } from './orchestrator';

export function speechAvailable(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function listVoices(): SpeechSynthesisVoice[] {
  return speechAvailable() ? window.speechSynthesis.getVoices() : [];
}

/** Assigns a distinct default voice per participant when none is configured. */
function pickVoice(p: Participant): SpeechSynthesisVoice | undefined {
  const voices = listVoices().filter((v) => v.lang.startsWith('en'));
  if (p.voice) return listVoices().find((v) => v.name === p.voice);
  if (!voices.length) return undefined;
  let h = 0;
  for (const c of p.id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return voices[h % voices.length];
}

/** [tool_3 translate] agent_message → speech; resolves with the spoken duration. */
export function makeSpeaker(enabled: () => boolean, onSpeech?: (p: Participant, text: string) => void): SpeakPort {
  return (text, speaker) => {
    onSpeech?.(speaker, text);
    const fallback = estimateDurationMs(text);
    if (!enabled() || !speechAvailable()) return new Promise((r) => setTimeout(() => r(fallback), Math.min(fallback, 1200)));
    return new Promise((resolve) => {
      const u = new SpeechSynthesisUtterance(text);
      const v = pickVoice(speaker);
      if (v) u.voice = v;
      u.pitch = speaker.pitch;
      u.rate = speaker.rate;
      const start = performance.now();
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve(performance.now() - start);
      };
      u.onend = done;
      u.onerror = done;
      // safety net if the engine never fires onend
      setTimeout(done, fallback * 2.5 + 3000);
      window.speechSynthesis.speak(u);
    });
  };
}

export function cancelSpeech() {
  if (speechAvailable()) window.speechSynthesis.cancel();
}
