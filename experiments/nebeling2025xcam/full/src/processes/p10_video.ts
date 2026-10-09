import type { App } from '../app';

/** recording — captured camera footage as a video file. */
export interface Recording {
  id: number;
  url: string;
  blob: Blob;
  mime: string;
  duration: number;
  trigger: 'manual' | 'auto';
  createdAt: Date;
}

/** Preferred container: MP4 (H.264) where MediaRecorder supports it, otherwise WebM. */
export function pickMimeType(isSupported: (t: string) => boolean): string {
  const prefs = ['video/mp4;codecs=avc1.42E01E', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  return prefs.find((t) => isSupported(t)) ?? '';
}

/**
 * Process 10 — Video capture and playback.
 *   view_1 → [tool_1 execute] → recording_1 → [tool_1 execute] → playback_1
 * The captured view is the Program output (by default it shows Cam 1 = view_1).
 */
export class VideoCapture {
  recordings: Recording[] = [];
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private startedAt = 0;
  private trigger: Recording['trigger'] = 'manual';
  /** start/stop automatically with track runs and automatic switching */
  autoRecord = false;
  source: 'program' | 'preview' = 'program';
  readonly mime = typeof MediaRecorder !== 'undefined' ? pickMimeType((t) => MediaRecorder.isTypeSupported(t)) : '';
  onUpdate: () => void = () => {};
  private nextId = 1;

  constructor(private app: App) {}

  get recording() {
    return !!this.recorder;
  }

  get elapsed() {
    return this.recorder ? performance.now() / 1000 - this.startedAt : 0;
  }

  /** [tool_1 execute] → recording */
  start(trigger: Recording['trigger'] = 'manual') {
    if (this.recorder) return;
    const canvas = this.source === 'program' ? this.app.views.program : this.app.views.preview;
    const stream = canvas.captureStream(30);
    const rec = new MediaRecorder(stream, this.mime ? { mimeType: this.mime, videoBitsPerSecond: 6_000_000 } : undefined);
    this.chunks = [];
    this.trigger = trigger;
    rec.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
    rec.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      if (!this.chunks.length) {
        this.app.log(10, 'recording discarded', 'no frames captured');
        this.onUpdate();
        return;
      }
      const mime = rec.mimeType || this.mime || 'video/webm';
      const blob = new Blob(this.chunks, { type: mime });
      const r: Recording = {
        id: this.nextId++,
        url: URL.createObjectURL(blob),
        blob,
        mime,
        duration: performance.now() / 1000 - this.startedAt,
        trigger: this.trigger,
        createdAt: new Date(),
      };
      this.recordings.unshift(r);
      this.app.log(10, 'tool_1 execute → recording', `#${r.id} ${r.duration.toFixed(1)}s ${mime.split(';')[0]}`);
      this.onUpdate();
    };
    rec.start(250);
    this.recorder = rec;
    this.startedAt = performance.now() / 1000;
    this.app.log(10, 'recording started', trigger);
    this.onUpdate();
  }

  stop() {
    if (!this.recorder) return;
    this.recorder.requestData();
    this.recorder.stop();
    this.recorder = null;
    this.onUpdate();
  }

  /** Automatic trigger hook (track runs, auto switching). */
  auto(active: boolean) {
    if (!this.autoRecord) return;
    if (active) this.start('auto');
    else if (this.trigger === 'auto') this.stop();
  }

  /** [tool_1 execute] → playback */
  play(r: Recording, video: HTMLVideoElement) {
    video.src = r.url;
    video.play().catch(() => {});
    this.app.log(10, 'tool_1 execute → playback', `#${r.id}`);
  }

  extension(r: Recording) {
    return r.mime.includes('mp4') ? 'mp4' : 'webm';
  }
}
