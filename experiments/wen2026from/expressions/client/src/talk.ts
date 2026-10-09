// Process 2: talking with the companion inside vr_sanctuary.
//   vr_sanctuary + utterance → [tool_2 generate] → vr_sanctuary + reply → [human specify] → utterance (loop)
import { state } from './state.ts';
import { h } from './ui.ts';
import { respond, speak } from './tools/responder.ts';
import type { VrSanctuary } from './tools/sanctuary.ts';

type Recognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start(): void;
  stop(): void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
};

function makeRecognizer(): Recognition | null {
  const Ctor = (window as unknown as Record<string, new () => Recognition>).SpeechRecognition ??
    (window as unknown as Record<string, new () => Recognition>).webkitSpeechRecognition;
  if (!Ctor) return null;
  const r = new Ctor();
  r.lang = navigator.language || 'en-US';
  r.interimResults = true;
  r.continuous = true;
  return r;
}

export function mountTalk(overlay: HTMLElement, sanctuary: VrSanctuary) {
  const transcript = h('div', { class: 'transcript', 'aria-live': 'polite' });
  const status = h('div', { class: 'talk-status' }, 'Hold the button (or Space, or a VR trigger) and speak.');
  const mic = h('button', { class: 'mic', type: 'button', 'aria-label': 'Hold to talk' }, '🎙 Hold to talk');
  const text = h('input', { type: 'text', placeholder: 'or type to your companion…', maxlength: '500' });
  const form = h('form', { class: 'talk-form' }, text, h('button', { type: 'submit' }, 'Say'));
  overlay.append(transcript, h('div', { class: 'talk-bar' }, mic, form), status);

  let busy = false;
  const line = (who: string, t: string) => {
    transcript.append(h('div', { class: `line ${who}` }, h('b', {}, who === 'you' ? 'You' : 'Companion'), ' ', t));
    while (transcript.children.length > 8) transcript.firstChild!.remove();
  };

  // [tool_2 generate] utterance → reply (spoken), then back to awaiting the next utterance.
  const handleUtterance = async (utterance: string) => {
    utterance = utterance.trim();
    if (!utterance || busy) return;
    busy = true;
    line('you', utterance);
    const reply = respond(utterance, sanctuary.info, state.p2.turns.length);
    state.p2.turns.push({ utterance, reply });
    line('companion', reply);
    status.textContent = 'Your companion is speaking…';
    sanctuary.setSpeaking(true);
    await speak(reply, sanctuary.info);
    sanctuary.setSpeaking(false);
    status.textContent = 'Hold to talk again whenever you like.';
    busy = false;
  };

  form.onsubmit = (e) => {
    e.preventDefault();
    const t = text.value;
    text.value = '';
    void handleUtterance(t);
  };

  // [human specify] utterance as audio via push-to-talk speech recognition.
  const rec = makeRecognizer();
  let heard = '';
  let listening = false;
  if (!rec) {
    mic.disabled = true;
    mic.textContent = '🎙 Speech not supported here';
    mic.title = 'This browser has no speech recognition; type instead.';
  } else {
    rec.onresult = (e) => {
      heard = Array.from(e.results).map((r) => r[0].transcript).join(' ');
      status.textContent = `“${heard}”`;
    };
    rec.onerror = (e) => (status.textContent = `Microphone: ${e.error}`);
    rec.onend = () => {
      listening = false;
      mic.classList.remove('on');
      const said = heard;
      heard = '';
      if (said) void handleUtterance(said);
    };
  }
  const down = () => {
    if (!rec || listening || busy) return;
    speechSynthesis?.cancel();
    listening = true;
    heard = '';
    mic.classList.add('on');
    status.textContent = 'Listening…';
    try {
      rec.start();
    } catch {
      listening = false;
    }
  };
  const up = () => {
    if (rec && listening) rec.stop();
  };
  mic.addEventListener('pointerdown', down);
  mic.addEventListener('pointerup', up);
  mic.addEventListener('pointerleave', up);
  const key = (e: KeyboardEvent) => {
    if (e.code !== 'Space' || document.activeElement === text) return;
    e.preventDefault();
    if (e.type === 'keydown' && !e.repeat) down();
    if (e.type === 'keyup') up();
  };
  window.addEventListener('keydown', key);
  window.addEventListener('keyup', key);
  sanctuary.onPushToTalk((d) => (d ? down() : up()));

  return () => {
    window.removeEventListener('keydown', key);
    window.removeEventListener('keyup', key);
    speechSynthesis?.cancel();
  };
}
