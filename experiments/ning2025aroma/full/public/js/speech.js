// tool_3 = speech transcription API (Web Speech SpeechRecognition)
// tool_4 = text-to-speech API (Web Speech speechSynthesis)

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
export const canListen = Boolean(Recognition);

let ac;
/** Short tone so a blind user knows when the microphone opens and closes. */
export function earcon(freq = 880, ms = 120) {
  try {
    ac ||= new AudioContext();
    const o = ac.createOscillator(), g = ac.createGain();
    o.frequency.value = freq; g.gain.value = 0.15;
    o.connect(g).connect(ac.destination);
    o.start(); o.stop(ac.currentTime + ms / 1000);
  } catch { /* audio not available */ }
}

let activeRec = null;
/**
 * tool_3 translate: one spoken utterance (instruction audio) → text.
 * @returns {Promise<string>} final transcript ('' when nothing was heard)
 */
export function tool3_listen({ onInterim, lang = navigator.language || 'en-US' } = {}) {
  if (!Recognition) return Promise.reject(new Error('Speech recognition is not supported in this browser. Use the text field.'));
  tool4_cancel();
  return new Promise((resolve, reject) => {
    const rec = new Recognition();
    activeRec = rec;
    rec.lang = lang; rec.interimResults = true; rec.continuous = false; rec.maxAlternatives = 1;
    let final = '';
    rec.onresult = (ev) => {
      let interim = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const r = ev.results[i];
        if (r.isFinal) final += r[0].transcript; else interim += r[0].transcript;
      }
      onInterim?.((final + ' ' + interim).trim());
    };
    rec.onerror = (ev) => { if (ev.error === 'no-speech' || ev.error === 'aborted') return; reject(new Error(`Speech recognition error: ${ev.error}`)); };
    rec.onend = () => { activeRec = null; earcon(520); resolve(final.trim()); };
    earcon(880);
    rec.start();
  });
}
export const stopListening = () => activeRec?.stop();
export const isListening = () => Boolean(activeRec);

// ------------------------------------------------------------------ tool_4

const queue = [];
let speaking = false;
let voice = null;
const pickVoice = () => {
  const vs = speechSynthesis.getVoices();
  const lang = (navigator.language || 'en').slice(0, 2);
  voice = vs.find((v) => v.lang.startsWith(lang) && /natural|enhanced|premium|google/i.test(v.name)) || vs.find((v) => v.lang.startsWith(lang)) || null;
};
if ('speechSynthesis' in window) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }

export const ttsRate = { value: Number(localStorage.getItem('ttsRate') || 1.05) };

/**
 * tool_4 translate: text → speech. Alerts jump the queue.
 * @returns {Promise<void>} resolves when this text has been spoken (or cancelled)
 */
export function tool4_speak(text, { priority = 'normal' } = {}) {
  if (!text || !('speechSynthesis' in window)) return Promise.resolve();
  return new Promise((resolve) => {
    const item = { text, resolve };
    if (priority === 'alert') queue.unshift(item); else queue.push(item);
    pump();
  });
}
function pump() {
  if (speaking || !queue.length || activeRec) return;
  const { text, resolve } = queue.shift();
  const u = new SpeechSynthesisUtterance(text);
  if (voice) u.voice = voice;
  u.rate = ttsRate.value;
  speaking = true;
  const done = () => { speaking = false; resolve(); pump(); };
  u.onend = done; u.onerror = done;
  speechSynthesis.speak(u);
}
export function tool4_cancel() {
  while (queue.length) queue.shift().resolve();
  speechSynthesis?.cancel();
  speaking = false;
}
export const isSpeaking = () => speaking || queue.length > 0;
export const resumeSpeech = () => pump();
