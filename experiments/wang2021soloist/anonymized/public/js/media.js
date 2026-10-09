// tool_2 — browser media engine: synchronized playback (execute), take processing (execute).

/** Keeps the video and the separated audio tracks in sync; track = mix | acc | voc | both | none. */
export class Player {
  constructor(video, acc, voc) {
    this.video = video; this.acc = acc; this.voc = voc; this.track = 'mix';
    this.stopAt = null; this.onStop = null;
    const sync = () => {
      for (const a of [this.acc, this.voc]) {
        if (!a.paused && Math.abs(a.currentTime - video.currentTime) > 0.08) a.currentTime = video.currentTime;
      }
      if (this.stopAt != null && video.currentTime >= this.stopAt) this.pause();
      requestAnimationFrame(sync);
    };
    requestAnimationFrame(sync);
    video.addEventListener('seeked', () => { for (const a of [acc, voc]) a.currentTime = video.currentTime; });
    video.addEventListener('pause', () => { acc.pause(); voc.pause(); });
    video.addEventListener('ended', () => this.pause());
  }
  setTrack(track) {
    this.track = track;
    this.video.muted = track !== 'mix';
    this.acc.muted = !(track === 'acc' || track === 'both');
    this.voc.muted = !(track === 'voc' || track === 'both');
    this.voc.volume = track === 'both' ? 0.6 : 1;
  }
  async play() {
    for (const a of [this.acc, this.voc]) a.currentTime = this.video.currentTime;
    await this.video.play();
    if (this.track !== 'mix') await Promise.all([this.acc.play(), this.voc.play()]).catch(() => {});
  }
  pause() {
    this.video.pause(); this.acc.pause(); this.voc.pause();
    if (this.stopAt != null) { this.stopAt = null; const cb = this.onStop; this.onStop = null; cb && cb(); }
  }
  seek(t) { this.video.currentTime = Math.max(0, t); }
  get time() { return this.video.currentTime; }
  get playing() { return !this.video.paused; }

  /** tool_2 execute (r12 + r8 → r14): play one phrase clip, resolves at its end. */
  playClip(seg, track) {
    return new Promise((resolve) => {
      if (this.stopAt != null) this.pause();
      const prev = this.track;
      this.setTrack(track);
      this.seek(seg.start);
      const go = () => {
        this.stopAt = seg.end;
        this.onStop = () => { this.setTrack(prev); resolve(); };
        this.play();
      };
      this.video.addEventListener('seeked', go, { once: true });
    });
  }
}

/** Records the microphone while `during()` runs (human generate → r15). */
export async function recordWhile(during) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  });
  const rec = new MediaRecorder(stream);
  const chunks = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const stopped = new Promise((r) => (rec.onstop = r));
  rec.start();
  await during();
  rec.stop();
  await stopped;
  stream.getTracks().forEach((t) => t.stop());
  return new Blob(chunks, { type: rec.mimeType });
}

/** tool_2 execute (r15 → r16): decode, mono-mix, trim latency, resample to 16 kHz, encode WAV. */
export async function processTake(blob, latencyMs, clipDur) {
  const ac = new AudioContext();
  const decoded = await ac.decodeAudioData(await blob.arrayBuffer());
  ac.close();
  const sr = 16000;
  const offset = Math.min(latencyMs / 1000, decoded.duration);
  const length = Math.max(1, Math.round(Math.min(clipDur, decoded.duration - offset) * sr));
  const off = new OfflineAudioContext(1, length, sr);
  const src = off.createBufferSource();
  src.buffer = decoded; src.connect(off.destination);
  src.start(0, offset);
  const rendered = await off.startRendering();
  const pcm = rendered.getChannelData(0);
  return { wav: encodeWav(pcm, sr), pcm, sampleRate: sr };
}

export function encodeWav(pcm, sr) {
  const buf = new ArrayBuffer(44 + pcm.length * 2);
  const v = new DataView(buf);
  const str = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true);
  v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data');
  v.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 0x7fff, true);
  return new Blob([buf], { type: 'audio/wav' });
}
