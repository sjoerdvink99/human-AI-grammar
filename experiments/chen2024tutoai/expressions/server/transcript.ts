// Parse transcript_1 from SRT, WebVTT, "[mm:ss] text" lines, or plain text.
import type { TranscriptSegment } from './types.ts';

function toSeconds(ts: string): number {
  const parts = ts.trim().replace(',', '.').split(':').map(Number);
  return parts.reduce((acc, p) => acc * 60 + p, 0);
}

const CUE = /(\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{1,3}\s*-->\s*(\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{1,3}/;
const INLINE = /^\s*[\[(]?((?:\d{1,2}:)?\d{1,2}:\d{2})[\])]?\s*[-–:]?\s*(.*)$/;

export function parseTranscript(raw: string, duration: number): TranscriptSegment[] {
  const text = raw.replace(/\r/g, '').trim();
  if (!text) return [];
  const lines = text.split('\n');

  // SRT / VTT
  if (lines.some((l) => CUE.test(l))) {
    const segs: TranscriptSegment[] = [];
    let cur: TranscriptSegment | null = null;
    for (const line of lines) {
      const m = line.match(CUE);
      if (m) {
        const [a, b] = line.split('-->');
        cur = { start: toSeconds(a), end: toSeconds(b.trim().split(/\s/)[0]), text: '' };
        segs.push(cur);
      } else if (cur && line.trim() && !/^\d+$/.test(line.trim())) {
        cur.text = (cur.text + ' ' + line.replace(/<[^>]+>/g, '').trim()).trim();
      } else if (!line.trim()) {
        cur = null;
      }
    }
    return segs.filter((s) => s.text);
  }

  // "[mm:ss] text" lines
  const inline = lines.map((l) => l.match(INLINE)).filter(Boolean) as RegExpMatchArray[];
  if (inline.length >= Math.max(1, lines.filter((l) => l.trim()).length * 0.5)) {
    const segs = inline.map((m) => ({ start: toSeconds(m[1]), end: 0, text: m[2].trim() }));
    segs.forEach((s, i) => (s.end = i + 1 < segs.length ? segs[i + 1].start : Math.max(duration, s.start + 5)));
    return segs.filter((s) => s.text);
  }

  // Plain text: split into sentences and spread them evenly over the video by character count.
  const sentences = text.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
  const total = sentences.reduce((a, s) => a + s.length, 0) || 1;
  const dur = duration > 0 ? duration : sentences.length * 4;
  let t = 0;
  return sentences.map((s) => {
    const len = (s.length / total) * dur;
    const seg = { start: round(t), end: round(t + len), text: s };
    t += len;
    return seg;
  });
}

const round = (n: number) => Math.round(n * 10) / 10;

export function formatTime(t: number): string {
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function transcriptAsText(segs: TranscriptSegment[]): string {
  return segs.map((s) => `[${s.start.toFixed(1)}-${s.end.toFixed(1)}] ${s.text}`).join('\n');
}
