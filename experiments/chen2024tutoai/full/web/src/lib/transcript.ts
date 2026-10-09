import type { TranscriptSegment } from '../types';

/** Parse "hh:mm:ss,mmm", "mm:ss.s", "ss" into seconds. */
export function parseTime(t: string): number {
  const parts = t.trim().replace(',', '.').split(':').map(Number);
  if (parts.some((p) => Number.isNaN(p))) return NaN;
  return parts.reduce((acc, p) => acc * 60 + p, 0);
}

export function formatTime(s: number): string {
  if (!Number.isFinite(s)) return '–';
  const m = Math.floor(s / 60);
  const sec = s - m * 60;
  return `${m}:${sec.toFixed(1).padStart(4, '0')}`;
}

const CUE = /(\d{1,2}:)?\d{1,2}:\d{2}([.,]\d+)?\s*-->\s*(\d{1,2}:)?\d{1,2}:\d{2}([.,]\d+)?/;

/**
 * Accepts SRT, WebVTT, JSON ([{start,end,text}]) or lines like "[0:12] text" / "0:12 text".
 */
export function parseTranscript(src: string): TranscriptSegment[] {
  const text = src.replace(/\r/g, '').trim();
  if (!text) return [];
  if (text.startsWith('[') && text.includes('"text"')) {
    const arr = JSON.parse(text) as { start: number | string; end?: number | string; text: string }[];
    const segs = arr.map((s) => ({
      start: typeof s.start === 'number' ? s.start : parseTime(s.start),
      end: s.end == null ? NaN : typeof s.end === 'number' ? s.end : parseTime(s.end),
      text: String(s.text).trim(),
    }));
    return fillEnds(segs);
  }
  if (CUE.test(text)) {
    const segs: TranscriptSegment[] = [];
    for (const block of text.split(/\n\s*\n/)) {
      const lines = block.split('\n');
      const i = lines.findIndex((l) => CUE.test(l));
      if (i < 0) continue;
      const [a, b] = lines[i].split('-->');
      const body = lines.slice(i + 1).join(' ').replace(/<[^>]+>/g, '').trim();
      if (!body) continue;
      segs.push({ start: parseTime(a), end: parseTime(b.trim().split(/\s/)[0]), text: body });
    }
    return segs;
  }
  // Timestamp-prefixed lines, optionally with the timestamp on its own line.
  const segs: TranscriptSegment[] = [];
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const TS = /^\[?((?:\d{1,2}:)?\d{1,2}:\d{2}(?:\.\d+)?)\]?\s*(.*)$/;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(TS);
    if (!m) {
      if (segs.length) segs[segs.length - 1].text += ' ' + lines[i];
      continue;
    }
    segs.push({ start: parseTime(m[1]), end: NaN, text: m[2] });
  }
  if (!segs.length) throw new Error('No timestamps found. Use SRT, WebVTT, JSON or "[m:ss] text" lines.');
  return fillEnds(segs.filter((s) => s.text.trim()));
}

function fillEnds(segs: TranscriptSegment[]): TranscriptSegment[] {
  return segs
    .sort((a, b) => a.start - b.start)
    .map((s, i, all) => ({ ...s, end: Number.isFinite(s.end) ? s.end : (all[i + 1]?.start ?? s.start + 4) }));
}

export function segmentsIn(transcript: TranscriptSegment[], start: number, end: number) {
  return transcript.filter((s) => s.end > start && s.start < end);
}
