// Sensor inputs: video_stream, audio_stream, gaze_points*, and [tool_1 translate] (speech -> user_instruction).

export class Sensors {
  constructor(videoEl, stageEl) {
    this.video = videoEl;
    this.stage = stageEl;
    this.gaze = []; // gaze_points*: {x,y,t} normalized to the video frame
    this.speech = []; // {text, t, final}
    this.interim = '';
    this.onSpeech = () => {};
    this.recognition = null;
    this.stage.addEventListener('pointermove', (e) => this.#onPointer(e));
    this.stage.addEventListener('pointerdown', (e) => this.#onPointer(e));
  }

  async startCamera() {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720 }, audio: true });
    this.video.srcObject = stream;
    this.video.muted = true;
    await this.video.play();
    this.startSpeech();
  }

  async loadFile(file) {
    this.video.srcObject = null;
    this.video.src = URL.createObjectURL(file);
    this.video.loop = true;
    this.video.muted = true;
    await this.video.play();
    this.startSpeech();
  }

  get ready() { return this.video.readyState >= 2 && this.video.videoWidth > 0; }

  /** Visible content rectangle of the <video> (object-fit: contain). */
  contentRect() {
    const r = this.video.getBoundingClientRect();
    const vw = this.video.videoWidth || 16, vh = this.video.videoHeight || 9;
    const scale = Math.min(r.width / vw, r.height / vh);
    const w = vw * scale, h = vh * scale;
    return { left: r.left + (r.width - w) / 2, top: r.top + (r.height - h) / 2, width: w, height: h };
  }

  #onPointer(e) {
    const c = this.contentRect();
    const x = (e.clientX - c.left) / c.width, y = (e.clientY - c.top) / c.height;
    if (x < 0 || x > 1 || y < 0 || y > 1) return;
    const t = performance.now();
    this.gaze.push({ x, y, t });
    const cutoff = t - 15000;
    while (this.gaze.length && this.gaze[0].t < cutoff) this.gaze.shift();
  }

  /** Pointer events fire only on movement; resample so a still pointer still counts as dwell. */
  tickGaze() {
    const last = this.gaze[this.gaze.length - 1];
    const t = performance.now();
    if (last && t - last.t > 60 && t - last.t < 5000) this.gaze.push({ x: last.x, y: last.y, t });
  }

  gazeSince(t0) { return this.gaze.filter((p) => p.t >= t0); }

  captureFrame(maxW = 768) {
    const vw = this.video.videoWidth, vh = this.video.videoHeight;
    const s = Math.min(1, maxW / vw);
    const c = document.createElement('canvas');
    c.width = Math.round(vw * s); c.height = Math.round(vh * s);
    c.getContext('2d').drawImage(this.video, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.8);
  }

  get speechSupported() { return !!(window.SpeechRecognition || window.webkitSpeechRecognition); }

  startSpeech() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR || this.recognition) return;
    const rec = new SR();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = navigator.language || 'en-US';
    rec.onresult = (ev) => {
      let interim = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const r = ev.results[i];
        if (r.isFinal) this.pushSpeech(r[0].transcript.trim());
        else interim += r[0].transcript;
      }
      this.interim = interim;
      this.onSpeech();
    };
    rec.onend = () => { if (this.recognition) try { rec.start(); } catch {} };
    rec.onerror = () => {};
    try { rec.start(); this.recognition = rec; } catch {}
  }

  /** Also used by the typed fallback when the browser has no speech recognition. */
  pushSpeech(text) {
    if (!text) return;
    this.speech.push({ text, t: performance.now(), final: true });
    this.onSpeech();
  }

  get isSpeaking() { return this.interim.trim().length > 0; }
}

/** [tool_1 translate]: audio_stream -> user_instruction (final transcript segments since t0). */
export function tool1Transcribe(sensors, t0) {
  return sensors.speech.filter((s) => s.t >= t0 && s.final).map((s) => s.text).join(' ').trim();
}
