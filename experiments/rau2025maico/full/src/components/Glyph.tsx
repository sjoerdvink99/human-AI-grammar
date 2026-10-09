import type { Note } from '../../shared/types.ts';
import type { GlyphType } from '../store.ts';
import { VOICE_COLORS as VOICE_SHADES } from '../colors.ts';

export interface GlyphData {
  voices: Note[][];
  length: number;
  chroma: number[];
}

/** Small glyph drawn at a sample's position in the overview, centred at (0, 0). */
export function Glyph({ type, data, color, size, selected, marked, dimmed }: { type: GlyphType; data: GlyphData; color: string; size: number; selected: boolean; marked: boolean; dimmed: boolean }) {
  const opacity = dimmed ? 0.25 : 1;
  const stroke = selected ? '#111' : marked ? '#c8102e' : 'none';
  const sw = selected || marked ? 2 : 0;
  if (type === 'dot') {
    return <circle r={4 * size} fill={color} stroke={stroke} strokeWidth={sw} opacity={opacity} />;
  }
  const W = 34 * size;
  const H = 20 * size;
  if (type === 'chroma') {
    const R = 11 * size;
    const max = Math.max(...data.chroma, 1e-6);
    const pts = data.chroma.map((v, i) => {
      const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
      const r = 2 + (v / max) * (R - 2);
      return `${r * Math.cos(a)},${r * Math.sin(a)}`;
    });
    return (
      <g opacity={opacity}>
        <circle r={R + 1} fill="white" stroke={selected ? '#111' : marked ? '#c8102e' : '#ccc'} strokeWidth={selected || marked ? 2 : 0.5} />
        <polygon points={pts.join(' ')} fill={color} fillOpacity={0.75} stroke={color} />
      </g>
    );
  }
  const all = data.voices.flat();
  const lo = Math.min(...all.map((n) => n.pitch), 127);
  const hi = Math.max(...all.map((n) => n.pitch), 0);
  const span = Math.max(12, hi - lo + 1);
  const x = (t: number) => -W / 2 + (t / Math.max(1, data.length)) * W;
  const mid = (lo + hi) / 2;
  const y = (p: number) => -((p - mid) / span) * H;
  return (
    <g opacity={opacity}>
      <rect x={-W / 2 - 1} y={-H / 2 - 1} width={W + 2} height={H + 2} fill="white" stroke={stroke === 'none' ? color : stroke} strokeWidth={sw || 1} rx={2} />
      {type === 'pianoroll'
        ? data.voices.map((v, vi) =>
            v.map((n, i) => (
              <rect key={`${vi}-${i}`} x={x(n.start)} y={y(n.pitch) - H / span / 2} width={Math.max(0.8, x(n.start + n.duration) - x(n.start) - 0.3)} height={Math.max(1, H / span)} fill={data.voices.length > 1 ? VOICE_SHADES[vi % 4] : color} />
            )),
          )
        : data.voices.map((v, vi) => (
            <polyline
              key={vi}
              fill="none"
              stroke={data.voices.length > 1 ? VOICE_SHADES[vi % 4] : color}
              strokeWidth={1.4}
              points={v.flatMap((n) => [`${x(n.start)},${y(n.pitch)}`, `${x(n.start + n.duration)},${y(n.pitch)}`]).join(' ')}
            />
          ))}
    </g>
  );
}
