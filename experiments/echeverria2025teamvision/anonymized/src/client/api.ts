import type { SessionState } from '../shared/types.ts';

async function handle(r: Response): Promise<SessionState> {
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j as SessionState;
}

export const api = {
  state: () => fetch('/api/state').then(handle),
  annotations: (body: Partial<Pick<SessionState, 'categories' | 'labels' | 'episodes'>>) =>
    fetch('/api/annotations', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(handle),
  upload: (endpoint: string, files: File[] | File, extra: Record<string, string> = {}) => {
    const fd = new FormData();
    if (Array.isArray(files)) files.forEach((f) => fd.append('files', f));
    else fd.append('file', files);
    Object.entries(extra).forEach(([k, v]) => fd.append(k, v));
    return fetch(endpoint, { method: 'POST', body: fd }).then(handle);
  },
  post: (endpoint: string, body: Record<string, string> = {}) => {
    const fd = new FormData();
    Object.entries(body).forEach(([k, v]) => fd.append(k, v));
    return fetch(endpoint, { method: 'POST', body: fd }).then(handle);
  },
  speech: () => fetch('/api/speech', { method: 'POST' }).then(handle),
  sample: () => fetch('/api/sample', { method: 'POST' }).then(handle),
  reset: () => fetch('/api/reset', { method: 'POST' }).then(handle),
};

/** Non-WAV audio is decoded in the browser and re-encoded as 16-bit mono WAV so tool_1 can read it. */
export async function toWav(file: File): Promise<File> {
  if (/\.wav$/i.test(file.name) || !file.type.startsWith('audio')) return file;
  const ctx = new AudioContext();
  const buf = await ctx.decodeAudioData(await file.arrayBuffer());
  const ch = buf.getChannelData(0);
  const out = new DataView(new ArrayBuffer(44 + ch.length * 2));
  const w = (o: number, s: string) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); out.setUint32(4, 36 + ch.length * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
  out.setUint32(24, buf.sampleRate, true); out.setUint32(28, buf.sampleRate * 2, true);
  out.setUint16(32, 2, true); out.setUint16(34, 16, true); w(36, 'data'); out.setUint32(40, ch.length * 2, true);
  for (let i = 0; i < ch.length; i++) out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, ch[i])) * 32767, true);
  return new File([out.buffer], file.name.replace(/\.[^.]+$/, '') + '.wav', { type: 'audio/wav' });
}
