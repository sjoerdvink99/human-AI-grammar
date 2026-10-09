import type { Note } from '../../shared/types.ts';
import { pitchName } from '../../shared/types.ts';
import { VOICE_COLORS } from '../colors.ts';

interface Props {
  voices: Note[][];
  length: number;
  width?: number;
  height?: number;
  ghost?: Note[]; // e.g. the primer, drawn as outlines for comparison
  colors?: string[];
  axis?: boolean;
}

/** Detailed piano-roll rendering (detail_view / polyphonic_detail_view). */
export function PianoRoll({ voices, length, width = 360, height = 120, ghost, colors = VOICE_COLORS, axis = true }: Props) {
  const all = [...voices.flat(), ...(ghost ?? [])];
  if (all.length === 0) return <svg width={width} height={height} className="pianoroll" />;
  let lo = Math.min(...all.map((n) => n.pitch)) - 1;
  let hi = Math.max(...all.map((n) => n.pitch)) + 1;
  if (hi - lo < 12) {
    const mid = (hi + lo) / 2;
    lo = Math.floor(mid - 6);
    hi = Math.ceil(mid + 6);
  }
  const left = axis ? 30 : 0;
  const w = width - left;
  const rowH = height / (hi - lo + 1);
  const x = (t: number) => left + (t / Math.max(1, length)) * w;
  const y = (p: number) => (hi - p) * rowH;
  const rows = [];
  for (let p = lo; p <= hi; p++) {
    const black = [1, 3, 6, 8, 10].includes(p % 12);
    rows.push(<rect key={p} x={left} y={y(p)} width={w} height={rowH} fill={black ? '#eef0f3' : '#fafbfc'} />);
  }
  const bars = [];
  for (let t = 0; t <= length; t += 4)
    bars.push(<line key={t} x1={x(t)} x2={x(t)} y1={0} y2={height} stroke={t % 16 === 0 ? '#b8bec7' : '#e2e5ea'} strokeWidth={t % 16 === 0 ? 1 : 0.5} />);
  return (
    <svg width={width} height={height} className="pianoroll">
      {rows}
      {bars}
      {axis &&
        Array.from({ length: hi - lo + 1 }, (_, i) => lo + i)
          .filter((p) => p % 12 === 0)
          .map((p) => (
            <text key={p} x={2} y={y(p) + rowH - 1} fontSize={9} fill="#666">
              {pitchName(p)}
            </text>
          ))}
      {ghost?.map((n, i) => (
        <rect key={`g${i}`} x={x(n.start)} y={y(n.pitch)} width={Math.max(1, x(n.start + n.duration) - x(n.start))} height={rowH} fill="none" stroke="#999" strokeDasharray="2 2" />
      ))}
      {voices.map((v, vi) =>
        v.map((n, i) => (
          <rect key={`${vi}-${i}`} x={x(n.start) + 0.5} y={y(n.pitch)} width={Math.max(1, x(n.start + n.duration) - x(n.start) - 1)} height={Math.max(1, rowH)} rx={1.5} fill={colors[vi % colors.length]}>
            <title>{`${pitchName(n.pitch)} @ step ${n.start}, ${n.duration}/16`}</title>
          </rect>
        )),
      )}
    </svg>
  );
}
