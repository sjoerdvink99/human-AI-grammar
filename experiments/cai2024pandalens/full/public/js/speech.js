// model_4 — speech recognition. Uses the browser's Web Speech API (continuous), with a typed fallback.
// While no consumer is listening, recognised words go into a rolling "speech" buffer used by model_2.
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
export const speechSupported = !!SR;

let rec = null, running = false;
let listener = null;               // { resolve, onInterim, text, timer, silenceTimer }
const ambientWords = [];           // [{t, text}] recent speech not addressed to the assistant
const stateCbs = new Set();
export const onSpeechState = (cb) => stateCbs.add(cb);
const emit = (s) => stateCbs.forEach((cb) => cb(s));

export function startSpeech(lang = navigator.language || 'en-US') {
  if (!SR || running) return;
  rec = new SR();
  rec.continuous = true; rec.interimResults = true; rec.lang = lang;
  rec.onresult = (e) => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) handleFinal(r[0].transcript.trim());
      else interim += r[0].transcript;
    }
    if (listener && interim) { listener.onInterim?.(listener.text + ' ' + interim); bumpSilence(); }
  };
  rec.onerror = (e) => emit(`mic: ${e.error}`);
  rec.onend = () => { if (running) try { rec.start(); } catch { /* already */ } };
  running = true;
  try { rec.start(); emit('listening'); } catch { /* */ }
}

function handleFinal(text) {
  if (!text) return;
  if (listener) { listener.text = (listener.text + ' ' + text).trim(); listener.onInterim?.(listener.text); bumpSilence(); }
  else { ambientWords.push({ t: Date.now(), text }); }
}

function bumpSilence() {
  if (!listener) return;
  clearTimeout(listener.timer);   // user has started talking: cancel the no-response timeout
  clearTimeout(listener.silenceTimer);
  listener.silenceTimer = setTimeout(() => finish(listener.text || null), 1800);
}

function finish(value) {
  if (!listener) return;
  const l = listener; listener = null;
  clearTimeout(l.timer); clearTimeout(l.silenceTimer);
  l.resolve(value && value.trim() ? value.trim() : null);
}

/** Wait for the user to say something addressed to the assistant. Resolves with text, or null if they stay silent. */
export function listen({ timeoutMs = 10000, onInterim } = {}) {
  finish(null);
  return new Promise((resolve) => {
    listener = { resolve, onInterim, text: '' };
    if (timeoutMs) listener.timer = setTimeout(() => finish(null), timeoutMs);
  });
}
export const cancelListen = () => finish(null);
export const isListening = () => !!listener;

/** Typed fallback: behaves like a final spoken utterance. */
export function inject(text) {
  if (listener) { listener.text = text; finish(text); }
  else ambientWords.push({ t: Date.now(), text });
}

/** Transcript of recent un-addressed speech (for model_2). */
export function recentSpeech(windowMs = 15000) {
  const cut = Date.now() - windowMs;
  while (ambientWords.length && ambientWords[0].t < cut) ambientWords.shift();
  return ambientWords.map((w) => w.text).join(' ');
}
