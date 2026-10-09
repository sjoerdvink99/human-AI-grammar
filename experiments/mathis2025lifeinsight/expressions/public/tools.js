// Deterministic tool steps that run in the browser.

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
export const canTranscribe = Boolean(Recognition);
export const canSpeak = 'speechSynthesis' in window;

/**
 * [tool_1 translate]: spoken_question_1 (live mic audio) -> question_1 (text).
 * Returns a controller; call stop() when the user releases the Ask button.
 * `done` resolves with the final transcript.
 */
export function transcribe({ lang = navigator.language || 'en-US', onPartial } = {}) {
  const rec = new Recognition();
  rec.lang = lang;
  rec.interimResults = true;
  rec.continuous = true;
  let finalText = '';
  let interim = '';
  const done = new Promise((resolve, reject) => {
    rec.onresult = (e) => {
      interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalText += r[0].transcript;
        else interim += r[0].transcript;
      }
      onPartial?.((finalText + interim).trim());
    };
    rec.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      reject(new Error(`speech recognition: ${e.error}`));
    };
    rec.onend = () => resolve((finalText + interim).trim());
  });
  rec.start();
  return { stop: () => rec.stop(), done };
}

/**
 * [tool_2 modify]: snapshot_1 -> snapshot_2.
 * Downscale so the long edge is at most maxEdge px and re-encode as JPEG.
 */
export async function prepareSnapshot(dataUrl, { maxEdge = 1024, quality = 0.85 } = {}) {
  const img = await loadImage(dataUrl);
  const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.round(img.naturalWidth * scale);
  const h = Math.round(img.naturalHeight * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; // flatten transparency
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  return { dataUrl: canvas.toDataURL('image/jpeg', quality), width: w, height: h };
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('could not decode image'));
    img.src = src;
  });
}

/** [tool_3 translate]: answer_1 (text) -> spoken_answer_1 (audio). Resolves when speech ends. */
export function speak(text, { rate = 1, lang } = {}) {
  if (!canSpeak) return Promise.resolve();
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.rate = rate;
  if (lang) u.lang = lang;
  return new Promise((resolve) => {
    u.onend = resolve;
    u.onerror = resolve;
    speechSynthesis.speak(u);
  });
}

export function stopSpeaking() {
  if (canSpeak) speechSynthesis.cancel();
}
