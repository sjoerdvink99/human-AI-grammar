import type { GlyphType, ViewSettings } from '../store.ts';

const GLYPHS: [GlyphType, string][] = [
  ['dot', 'Dot'],
  ['pianoroll', 'Mini piano roll'],
  ['contour', 'Pitch contour'],
  ['chroma', 'Pitch-class star'],
];

/** [human specify] view_settings / polyphonic_view_settings — glyph and color encodings */
export function ViewSettingsPanel({ value, onChange, colorOptions, sizeOptions }: { value: ViewSettings; onChange: (v: ViewSettings) => void; colorOptions: [string, string][]; sizeOptions: [string, string][] }) {
  return (
    <div className="view-settings">
      <h3>Glyph</h3>
      <div className="seg">
        {GLYPHS.map(([g, label]) => (
          <button key={g} className={value.glyph === g ? 'on' : ''} onClick={() => onChange({ ...value, glyph: g })}>
            {label}
          </button>
        ))}
      </div>
      <h3>Color by</h3>
      <select value={value.colorBy} onChange={(e) => onChange({ ...value, colorBy: e.target.value })}>
        {colorOptions.map(([k, l]) => (
          <option key={k} value={k}>
            {l}
          </option>
        ))}
      </select>
      <h3>Size by</h3>
      <select value={value.sizeBy} onChange={(e) => onChange({ ...value, sizeBy: e.target.value })}>
        <option value="none">Uniform</option>
        {sizeOptions.map(([k, l]) => (
          <option key={k} value={k}>
            {l}
          </option>
        ))}
      </select>
    </div>
  );
}

export function sizeScale(values: number[]): (v: number) => number {
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  return (v) => (hi > lo ? 0.7 + ((v - lo) / (hi - lo)) * 0.8 : 1);
}
