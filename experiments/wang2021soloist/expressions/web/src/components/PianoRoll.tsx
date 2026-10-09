import type { ErrorInterval, Note, PitchFrame } from '../types';
import { hzToMidi, midiName } from '../dsp/fft';

interface Props {
  t0: number;
  t1: number;
  notes: Note[]; // target / reference notes (same time base as t0..t1)
  performed?: Note[];
  pitch?: PitchFrame[]; // pitch line, same time base
  errors?: ErrorInterval[];
  playhead?: number | null;
  width?: number;
  height?: number;
  labels?: boolean;
  transpose?: number;
  /** shift the pitch line / performed notes by whole octaves to sit on the target notes */
  octaveAlign?: boolean;
}

const ERR_COLOR: Record<ErrorInterval['kind'], string> = {
  sharp: 'rgba(214, 69, 65, 0.22)',
  flat: 'rgba(52, 120, 220, 0.22)',
  missed: 'rgba(120, 120, 120, 0.22)',
  extra: 'rgba(170, 90, 200, 0.18)',
};

export function PianoRoll({ t0, t1, notes, performed, pitch, errors, playhead, width = 600, height = 180, labels = true, transpose = 0, octaveAlign = false }: Props) {
  let oct = 0;
  if (octaveAlign && notes.length) {
    const v = (pitch ?? []).filter((p) => p.f0 > 0).map((p) => hzToMidi(p.f0)).sort((a, b) => a - b);
    const tn = notes.map((n) => n.midi).sort((a, b) => a - b);
    if (v.length) oct = -12 * Math.round((v[v.length >> 1] - tn[tn.length >> 1]) / 12);
  }
  const voicedMidi = (pitch ?? []).filter((p) => p.f0 > 0).map((p) => hzToMidi(p.f0) + oct);
  const all = [...notes.map((n) => n.midi + transpose), ...(performed ?? []).map((n) => n.midi + oct), ...voicedMidi];
  let lo = all.length ? Math.floor(Math.min(...all)) - 2 : 55;
  let hi = all.length ? Math.ceil(Math.max(...all)) + 2 : 72;
  if (hi - lo < 12) { const mid = (hi + lo) / 2; lo = Math.floor(mid - 6); hi = Math.ceil(mid + 6); }
  const left = labels ? 34 : 0;
  const w = width - left;
  const span = Math.max(0.01, t1 - t0);
  const x = (t: number) => left + ((t - t0) / span) * w;
  const rowH = height / (hi - lo + 1);
  const y = (m: number) => (hi - m) * rowH;

  // pitch line segments (break on unvoiced/gaps)
  const paths: string[] = [];
  if (pitch) {
    let d = '';
    let prevT = -1;
    for (const p of pitch) {
      if (p.f0 <= 0 || (prevT >= 0 && p.t - prevT > 0.12)) { if (d) paths.push(d); d = ''; }
      if (p.f0 > 0) {
        const m = hzToMidi(p.f0) + oct;
        d += `${d ? 'L' : 'M'}${x(p.t).toFixed(1)},${(y(m) + rowH / 2).toFixed(1)}`;
      }
      prevT = p.t;
    }
    if (d) paths.push(d);
  }

  return (
    <svg width={width} height={height} className="pianoroll" role="img" aria-label="Piano roll">
      {Array.from({ length: hi - lo + 1 }, (_, i) => {
        const m = hi - i;
        const black = [1, 3, 6, 8, 10].includes(((m % 12) + 12) % 12);
        return (
          <g key={m}>
            <rect x={left} y={i * rowH} width={w} height={rowH} fill={black ? '#f1f3f5' : '#fafbfc'} />
            {labels && m % 12 === 0 && (
              <text x={2} y={i * rowH + rowH - 1} fontSize={Math.min(10, rowH + 2)} fill="#778">{midiName(m)}</text>
            )}
          </g>
        );
      })}
      {errors?.map((e, i) => (
        <rect key={'e' + i} x={x(e.start)} y={0} width={Math.max(1, x(e.end) - x(e.start))} height={height} fill={ERR_COLOR[e.kind]}>
          <title>{`${e.kind}${e.cents ? ` ${e.cents > 0 ? '+' : ''}${e.cents} cents` : ''}`}</title>
        </rect>
      ))}
      {notes.map((n, i) => (
        <rect key={'n' + i} x={x(n.start)} y={y(n.midi + transpose) + 1} width={Math.max(2, x(n.end) - x(n.start))} height={Math.max(2, rowH - 2)} rx={2} fill="#5b6b7f" opacity={0.75}>
          <title>{midiName(n.midi + transpose)}</title>
        </rect>
      ))}
      {performed?.map((n, i) => (
        <rect key={'p' + i} x={x(n.start)} y={y(n.midi + oct) + rowH * 0.3} width={Math.max(2, x(n.end) - x(n.start))} height={Math.max(1, rowH * 0.4)} fill="#f08a24" opacity={0.6} />
      ))}
      {paths.map((d, i) => <path key={'l' + i} d={d} stroke="#e0601a" strokeWidth={2} fill="none" />)}
      {oct !== 0 && (
        <text x={width - 4} y={12} fontSize={10} textAnchor="end" fill="#e0601a">your pitch shown {Math.abs(oct / 12)} octave{Math.abs(oct) > 12 ? 's' : ''} {oct > 0 ? 'up' : 'down'}</text>
      )}
      {playhead != null && playhead >= t0 && playhead <= t1 && (
        <line x1={x(playhead)} x2={x(playhead)} y1={0} y2={height} stroke="#111" strokeWidth={1.5} />
      )}
    </svg>
  );
}
