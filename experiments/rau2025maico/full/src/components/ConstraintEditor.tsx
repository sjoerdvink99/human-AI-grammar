import type { PitchConstraints } from '../../shared/types.ts';
import { PITCH_CLASS_NAMES, pitchName } from '../../shared/types.ts';

const PRESETS: [string, number[]][] = [
  ['All', [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]],
  ['C major', [0, 2, 4, 5, 7, 9, 11]],
  ['A minor', [9, 11, 0, 2, 4, 5, 7]],
  ['C pentatonic', [0, 2, 4, 7, 9]],
  ['Whole tone', [0, 2, 4, 6, 8, 10]],
];

/** Editor for pitch-range and pitch-class (chroma) constraints. */
export function ConstraintEditor({ value, onChange }: { value: PitchConstraints; onChange: (v: PitchConstraints) => void }) {
  const pcs = new Set(value.allowedPitchClasses);
  return (
    <div className="constraint-editor">
      <div className="row">
        <label>
          Lowest
          <input type="number" min={0} max={127} value={value.minPitch} onChange={(e) => onChange({ ...value, minPitch: Math.min(Number(e.target.value), value.maxPitch) })} />
          <span className="muted">{pitchName(value.minPitch)}</span>
        </label>
        <label>
          Highest
          <input type="number" min={0} max={127} value={value.maxPitch} onChange={(e) => onChange({ ...value, maxPitch: Math.max(Number(e.target.value), value.minPitch) })} />
          <span className="muted">{pitchName(value.maxPitch)}</span>
        </label>
      </div>
      <div className="pc-row">
        {PITCH_CLASS_NAMES.map((n, i) => (
          <button
            key={n}
            className={`pc ${pcs.has(i) ? 'on' : ''} ${n.includes('#') ? 'black' : ''}`}
            onClick={() => onChange({ ...value, allowedPitchClasses: pcs.has(i) ? value.allowedPitchClasses.filter((x) => x !== i) : [...value.allowedPitchClasses, i].sort((a, b) => a - b) })}
          >
            {n}
          </button>
        ))}
      </div>
      <div className="presets">
        {PRESETS.map(([name, set]) => (
          <button key={name} className="link" onClick={() => onChange({ ...value, allowedPitchClasses: set })}>
            {name}
          </button>
        ))}
      </div>
      {value.allowedPitchClasses.length === 0 && <p className="warn">Select at least one pitch class.</p>}
    </div>
  );
}
