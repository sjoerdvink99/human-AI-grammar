// tool_2 translate (visual half): render an MSK score as an SVG piano roll.
import { parseMsk, totalBeats, beatsPerBar, midiToNote } from './msk.js';

const COLORS = ['#e4572e', '#29335c', '#f3a712', '#669bbc', '#a8c686', '#8e5572', '#2a9d8f'];
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function renderPianoRoll(src, { width = 900 } = {}) {
  const score = typeof src === 'string' ? parseMsk(src) : src;
  const beats = Math.max(1, totalBeats(score));
  const bpb = beatsPerBar(score.meta);
  const pitched = score.tracks.flatMap((t) => t.events.flatMap((e) => e.pitches));
  const hasDrums = score.tracks.some((t) => t.wave === 'drums');
  const lo = pitched.length ? Math.min(...pitched) - 1 : 48;
  const hi = pitched.length ? Math.max(...pitched) + 1 : 72;
  const rowH = Math.max(3, Math.min(9, 260 / (hi - lo + 1)));
  const left = 34;
  const drumH = hasDrums ? 3 * 8 + 6 : 0;
  const rollH = (hi - lo + 1) * rowH;
  const height = rollH + drumH + 36;
  const xs = (width - left - 8) / beats;
  const X = (b) => left + b * xs;
  const parts = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="100%" role="img" aria-label="Piano roll">`);
  parts.push(`<rect x="0" y="0" width="${width}" height="${height}" fill="#fbfaf7"/>`);
  for (let p = lo; p <= hi; p++) {
    const y = (hi - p) * rowH;
    if ([1, 3, 6, 8, 10].includes(((p % 12) + 12) % 12)) parts.push(`<rect x="${left}" y="${y}" width="${width - left}" height="${rowH}" fill="#f0ede6"/>`);
    if (p % 12 === 0) parts.push(`<text x="2" y="${y + rowH}" font-size="9" fill="#777">${midiToNote(p)}</text>`);
  }
  for (let b = 0; b <= beats; b += bpb) {
    parts.push(`<line x1="${X(b)}" y1="0" x2="${X(b)}" y2="${rollH + drumH}" stroke="#ccc" stroke-width="${b % (bpb * 4) === 0 ? 1.2 : 0.5}"/>`);
    if (b < beats) parts.push(`<text x="${X(b) + 2}" y="${rollH + drumH + 12}" font-size="9" fill="#999">${b / bpb + 1}</text>`);
  }
  score.tracks.forEach((tr, ti) => {
    const c = COLORS[ti % COLORS.length];
    for (const e of tr.events) {
      if (e.drum) {
        const row = { k: 2, s: 1, h: 0 }[e.drum];
        parts.push(`<rect x="${X(e.start)}" y="${rollH + 4 + row * 8}" width="${Math.max(2, Math.min(e.dur, 0.25) * xs)}" height="6" fill="${c}"/>`);
      } else {
        for (const p of e.pitches) {
          parts.push(`<rect x="${X(e.start)}" y="${(hi - p) * rowH}" width="${Math.max(1.5, e.dur * xs - 1)}" height="${rowH - 0.5}" rx="1" fill="${c}" opacity="${0.45 + 0.5 * tr.vel}"><title>${esc(tr.name)} ${midiToNote(p)}</title></rect>`);
        }
      }
    }
  });
  if (hasDrums) parts.push(`<text x="2" y="${rollH + 18}" font-size="9" fill="#777">drums</text>`);
  // legend
  let lx = left;
  score.tracks.forEach((tr, ti) => {
    const label = `${tr.name} (${tr.wave})`;
    parts.push(`<rect x="${lx}" y="${height - 10}" width="8" height="8" fill="${COLORS[ti % COLORS.length]}"/><text x="${lx + 11}" y="${height - 3}" font-size="9" fill="#333">${esc(label)}</text>`);
    lx += 16 + label.length * 5.2;
  });
  parts.push('</svg>');
  return parts.join('');
}
