// tool_5 execute: (r14 program) -> (r15 trajectory) + (r16 spatialised audio)*
// Runs in the browser because it renders audio with the Web Audio API (OfflineAudioContext).
import type { Program, RenderedAudio, Trajectory } from '../shared/types';

export const WALK_SPEED = 120; // plan units per second

export interface ExecutionResult { trajectory: Trajectory; audio: RenderedAudio[]; duration: number; log: string[] }

/** Listener faces "up" the plan (north). Sources to the right pan right; distance from source lowers gain. */
export function spatialParams(lx: number, ly: number, sx: number, sy: number, radius: number) {
  const pan = Math.max(-1, Math.min(1, (sx - lx) / Math.max(1, radius)));
  const d = Math.hypot(sx - lx, sy - ly);
  const gain = 1 - 0.6 * Math.min(1, d / Math.max(1, radius));
  return { pan: Math.round(pan * 100) / 100, gain: Math.round(gain * 100) / 100 };
}

function encodeWav(buf: AudioBuffer): Blob {
  const ch = buf.numberOfChannels, len = buf.length, rate = buf.sampleRate;
  const data = new DataView(new ArrayBuffer(44 + len * ch * 2));
  const w = (o: number, s: string) => [...s].forEach((c, i) => data.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); data.setUint32(4, 36 + len * ch * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  data.setUint32(16, 16, true); data.setUint16(20, 1, true); data.setUint16(22, ch, true);
  data.setUint32(24, rate, true); data.setUint32(28, rate * ch * 2, true); data.setUint16(32, ch * 2, true);
  data.setUint16(34, 16, true); w(36, 'data'); data.setUint32(40, len * ch * 2, true);
  const chans = Array.from({ length: ch }, (_, i) => buf.getChannelData(i));
  let o = 44;
  for (let i = 0; i < len; i++) for (let c = 0; c < ch; c++) {
    const s = Math.max(-1, Math.min(1, chans[c][i]));
    data.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    o += 2;
  }
  return new Blob([data], { type: 'audio/wav' });
}

async function renderSpatial(clipUrl: string, pan: number, gain: number): Promise<{ url: string; duration: number }> {
  const bytes = await (await fetch(clipUrl)).arrayBuffer();
  const decoder = new AudioContext();
  const src = await decoder.decodeAudioData(bytes);
  await decoder.close();
  const ctx = new OfflineAudioContext(2, Math.ceil(src.duration * src.sampleRate), src.sampleRate);
  const node = ctx.createBufferSource();
  node.buffer = src;
  const g = ctx.createGain();
  g.gain.value = gain;
  const p = ctx.createStereoPanner();
  p.pan.value = pan;
  node.connect(g).connect(p).connect(ctx.destination);
  node.start();
  const out = await ctx.startRendering();
  return { url: URL.createObjectURL(encodeWav(out)), duration: out.duration };
}

export async function executeProgram(program: Program, clipUrl: (clipId: string) => string | undefined): Promise<ExecutionResult> {
  const trajectory: Trajectory = [];
  const audio: RenderedAudio[] = [];
  const log: string[] = [];
  let t = 0;
  let pos: [number, number] | undefined;
  for (const ins of program.instructions) {
    if (ins.op === 'MOVE') {
      if (pos) t += Math.hypot(ins.x - pos[0], ins.y - pos[1]) / WALK_SPEED;
      pos = [ins.x, ins.y];
      trajectory.push({ t: +t.toFixed(2), x: ins.x, y: ins.y });
      log.push(`${t.toFixed(1)}s MOVE ${ins.x} ${ins.y}`);
    } else {
      if (!pos) throw new Error('PLAY before any MOVE');
      const url = ins.clipId ? clipUrl(ins.clipId) : undefined;
      const { pan, gain } = spatialParams(pos[0], pos[1], ins.sx, ins.sy, ins.radius);
      if (!url) {
        log.push(`${t.toFixed(1)}s PLAY ${ins.zoneId}: no clip, skipped`);
        continue;
      }
      const r = await renderSpatial(url, pan, gain);
      audio.push({ clipId: ins.clipId, zoneId: ins.zoneId, startT: +t.toFixed(2), pan, gain, url: r.url });
      log.push(`${t.toFixed(1)}s PLAY ${ins.zoneId} pan=${pan} gain=${gain} (${r.duration.toFixed(1)}s)`);
      t += r.duration; // the listener stays in the zone while the clip plays
      trajectory.push({ t: +t.toFixed(2), x: pos[0], y: pos[1] });
    }
  }
  return { trajectory, audio, duration: t, log };
}

export function positionAt(traj: Trajectory, t: number): [number, number] | undefined {
  if (!traj.length) return undefined;
  if (t <= traj[0].t) return [traj[0].x, traj[0].y];
  for (let i = 1; i < traj.length; i++) {
    const a = traj[i - 1], b = traj[i];
    if (t <= b.t) {
      const k = b.t === a.t ? 1 : (t - a.t) / (b.t - a.t);
      return [a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k];
    }
  }
  const l = traj[traj.length - 1];
  return [l.x, l.y];
}
