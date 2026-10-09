// Browser sensing: camera (r13), location (r14/r26), ambient audio (r15), speech (r16),
// voice recordings (r24, r37, r42) and the capture tool (tool_1 execute -> r22).

let videoEl = null, videoStream = null, staticFrame = null;
let audioStream = null, audioCtx = null, analyser = null;
let recognizer = null, recognizing = false;
const speechLog = []; // {t, text, final}
let interim = { t: 0, text: '' };

export const hasSpeechRecognition = !!(window.SpeechRecognition || window.webkitSpeechRecognition);

// ---------- camera (r13) ----------
export async function startCamera(el) {
  videoEl = el;
  videoStream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, facingMode: 'environment' }, audio: false });
  el.srcObject = videoStream;
  await el.play();
  staticFrame = null;
}
export function stopCamera() { videoStream?.getTracks().forEach((t) => t.stop()); videoStream = null; }
export const cameraOn = () => !!videoStream;
/** Use an uploaded image as the camera frame (fallback when no webcam). */
export function setStaticFrame(img) { staticFrame = img; }
export const hasFrameSource = () => !!videoStream || !!staticFrame;

export function grabFrame(maxW = 640, quality = 0.8) {
  const src = videoStream ? videoEl : staticFrame;
  if (!src) throw new Error('No camera or image available');
  const w0 = src.videoWidth || src.naturalWidth, h0 = src.videoHeight || src.naturalHeight;
  const s = Math.min(1, maxW / w0);
  const c = document.createElement('canvas');
  c.width = Math.round(w0 * s); c.height = Math.round(h0 * s);
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', quality);
}

// tool_1 execute: take the still photo (r22). The visual cue (r23) is drawn by app.js.
export function tool1_executeCapture() { return grabFrame(1280, 0.9); }

// ---------- location (r14 / r26) ----------
let manualLocation = null;
export function setManualLocation(loc) { manualLocation = loc; }
export function getLocation() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(manualLocation);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy }),
      () => resolve(manualLocation), { timeout: 5000, maximumAge: 60000 });
  });
}

// ---------- microphone ----------
export async function startMic() {
  if (audioStream) return;
  audioStream = await navigator.mediaDevices.getUserMedia({ audio: true });
  audioCtx = new AudioContext();
  analyser = audioCtx.createAnalyser();
  analyser.fftSize = 2048;
  audioCtx.createMediaStreamSource(audioStream).connect(analyser);
  startRecognition();
}
export function stopMic() {
  recognizing = false; recognizer?.stop();
  audioStream?.getTracks().forEach((t) => t.stop()); audioStream = null;
  audioCtx?.close(); audioCtx = null; analyser = null;
}
export const micOn = () => !!audioStream;

function startRecognition() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return;
  recognizer = new SR();
  recognizer.continuous = true; recognizer.interimResults = true; recognizer.lang = navigator.language || 'en-US';
  recognizer.onresult = (e) => {
    let inter = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) speechLog.push({ t: Date.now(), text: r[0].transcript.trim() });
      else inter += r[0].transcript;
    }
    interim = { t: Date.now(), text: inter.trim() };
    speechListeners.forEach((fn) => fn());
  };
  recognizer.onend = () => { if (recognizing) setTimeout(() => { try { recognizer.start(); } catch {} }, 250); };
  recognizer.onerror = () => {};
  recognizing = true;
  try { recognizer.start(); } catch {}
}
const speechListeners = new Set();

/** Speech recognised since `since` (ms timestamp), including the current interim text. */
export function speechSince(since) {
  const finals = speechLog.filter((s) => s.t >= since).map((s) => s.text);
  if (interim.text && interim.t >= since) finals.push(interim.text);
  return finals.join(' ').trim();
}

/** Acoustic features of the live mic over `ms` milliseconds (input to model_2 / model_3). */
export async function sampleFeatures(ms = 3000) {
  if (!analyser) return null;
  const buf = new Float32Array(analyser.fftSize), freq = new Float32Array(analyser.frequencyBinCount);
  const binHz = audioCtx.sampleRate / analyser.fftSize;
  const rmsSeries = []; let cent = 0, zcr = 0, low = 0, mid = 0, high = 0, n = 0;
  const end = Date.now() + ms;
  while (Date.now() < end) {
    analyser.getFloatTimeDomainData(buf);
    analyser.getFloatFrequencyData(freq);
    let s = 0, z = 0;
    for (let i = 0; i < buf.length; i++) { s += buf[i] * buf[i]; if (i && (buf[i] >= 0) !== (buf[i - 1] >= 0)) z++; }
    rmsSeries.push(Math.sqrt(s / buf.length));
    let num = 0, den = 0, l = 0, m = 0, hi = 0;
    for (let i = 1; i < freq.length; i++) {
      const p = Math.pow(10, freq[i] / 10), f = i * binHz;
      num += f * p; den += p;
      if (f < 300) l += p; else if (f < 3000) m += p; else hi += p;
    }
    const tot = l + m + hi || 1;
    cent += den ? num / den : 0; zcr += z / buf.length; low += l / tot; mid += m / tot; high += hi / tot; n++;
    await new Promise((r) => setTimeout(r, 100));
  }
  const mean = rmsSeries.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(rmsSeries.reduce((a, b) => a + (b - mean) ** 2, 0) / n);
  const r3 = (x) => Math.round(x * 1000) / 1000;
  return { rms: r3(mean), peak: r3(Math.max(...rmsSeries)), variability: r3(sd), centroidHz: Math.round(cent / n), zcr: r3(zcr / n), bands: { low: r3(low / n), mid: r3(mid / n), high: r3(high / n) } };
}

/** Record the mic for `ms` and return a data URL. */
export async function recordClip(ms) {
  const rec = startRecorder();
  await new Promise((r) => setTimeout(r, ms));
  return rec.stop();
}

/** Ambient sample (r15): features + clip recorded concurrently. */
export async function sampleAmbient(ms = 3000) {
  if (!audioStream) return null;
  const [features, clip] = await Promise.all([sampleFeatures(ms), recordClip(ms)]);
  return { features, clip };
}

function startRecorder() {
  const chunks = [];
  const mr = new MediaRecorder(audioStream);
  mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  mr.start();
  return {
    stop: () => new Promise((resolve) => {
      mr.onstop = () => {
        const blob = new Blob(chunks, { type: (mr.mimeType || 'audio/webm').split(';')[0] });
        if (!blob.size) return resolve(null);
        const fr = new FileReader(); fr.onload = () => resolve(fr.result); fr.readAsDataURL(blob);
      };
      mr.stop();
    }),
  };
}

/** Voice recording with live transcript (r24 / r37 / r42 + transcript hint for model_4). */
export async function startVoice(onTranscript) {
  await startMic();
  const since = Date.now();
  const rec = startRecorder();
  const listener = () => onTranscript?.(speechSince(since));
  speechListeners.add(listener);
  return {
    async stop() {
      await new Promise((r) => setTimeout(r, 600)); // let final results arrive
      speechListeners.delete(listener);
      const audio = await rec.stop();
      return { audio, transcript: speechSince(since) };
    },
  };
}
