// tool_3 translate: agent_message (language) -> speech (audio), using the browser's Web Speech API.
import type { AgentSettings } from '../shared/types.ts';

export const speechAvailable = typeof window !== 'undefined' && 'speechSynthesis' in window;

export function listVoices(): SpeechSynthesisVoice[] {
  return speechAvailable ? window.speechSynthesis.getVoices().filter((v) => v.lang.startsWith('en')) : [];
}

export function speak(text: string, agent?: AgentSettings): Promise<void> {
  if (!speechAvailable) return Promise.resolve();
  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(text);
    const voices = window.speechSynthesis.getVoices();
    const v = agent?.voiceName ? voices.find((x) => x.name === agent.voiceName) : undefined;
    if (v) u.voice = v;
    u.rate = agent?.rate ?? 1;
    u.pitch = agent?.pitch ?? 1;
    u.onend = () => resolve();
    u.onerror = () => resolve();
    window.speechSynthesis.speak(u);
  });
}

export function stopSpeaking() {
  if (speechAvailable) window.speechSynthesis.cancel();
}
