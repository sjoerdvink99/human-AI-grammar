import type { Track } from '../types';
import { audioCtx } from './player';

/**
 * tool_2 execute (recording): captures performance_audio_1 from the microphone into raw PCM (recording_1).
 * Recording begins at an AudioContext time so it can be aligned with the reference playback.
 */
export class Recorder {
  private stream: MediaStream | null = null;
  private node: ScriptProcessorNode | null = null;
  private src: MediaStreamAudioSourceNode | null = null;
  private chunks: Float32Array[] = [];
  private startAt = 0;
  private firstChunkTime = -1;

  async open() {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
  }

  /** Start capturing; samples before `startAt` (AudioContext time) are discarded. */
  start(startAt: number) {
    if (!this.stream) throw new Error('microphone not open');
    const c = audioCtx();
    this.chunks = [];
    this.firstChunkTime = -1;
    this.startAt = startAt;
    this.src = c.createMediaStreamSource(this.stream);
    this.node = c.createScriptProcessor(2048, 1, 1);
    this.node.onaudioprocess = (e) => {
      if (this.firstChunkTime < 0) this.firstChunkTime = e.playbackTime - e.inputBuffer.duration;
      this.chunks.push(e.inputBuffer.getChannelData(0).slice());
    };
    const mute = c.createGain();
    mute.gain.value = 0;
    this.src.connect(this.node);
    this.node.connect(mute);
    mute.connect(c.destination);
  }

  stop(): Track {
    const c = audioCtx();
    this.node?.disconnect();
    this.src?.disconnect();
    this.node = null;
    this.src = null;
    const total = this.chunks.reduce((n, a) => n + a.length, 0);
    const all = new Float32Array(total);
    let o = 0;
    for (const a of this.chunks) { all.set(a, o); o += a.length; }
    const skip = Math.max(0, Math.round((this.startAt - Math.max(0, this.firstChunkTime)) * c.sampleRate));
    return { samples: all.slice(Math.min(skip, all.length)), sampleRate: c.sampleRate };
  }

  close() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }
}
