import type { Settings } from '../types';

/** settings (instruction record): the form every process starts from. */
export function SettingsPanel({ settings, onChange }: { settings: Settings; onChange: (s: Settings) => void }) {
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => onChange({ ...settings, [k]: v });
  const seq = settings.kind === 'sequential';
  return (
    <aside className="settings">
      <h2>Settings</h2>
      <label>
        Colormap type
        <div className="seg">
          {(['sequential', 'diverging'] as const).map((k) => (
            <button key={k} className={settings.kind === k ? 'on' : ''} onClick={() => set('kind', k)}>
              {k}
            </button>
          ))}
        </div>
      </label>
      <label>
        Lightness direction
        <select value={settings.direction} onChange={(e) => set('direction', e.target.value as Settings['direction'])}>
          <option value="dark-to-light">{seq ? 'dark → light' : 'dark ends, light centre'}</option>
          <option value="light-to-dark">{seq ? 'light → dark' : 'light ends, dark centre'}</option>
        </select>
      </label>
      <label>
        Lightness range (L*): {settings.lightnessMin}–{settings.lightnessMax}
        <div className="row">
          <input
            type="range"
            min={0}
            max={60}
            value={settings.lightnessMin}
            onChange={(e) => set('lightnessMin', Math.min(+e.target.value, settings.lightnessMax - 20))}
          />
          <input
            type="range"
            min={40}
            max={100}
            value={settings.lightnessMax}
            onChange={(e) => set('lightnessMax', Math.max(+e.target.value, settings.lightnessMin + 20))}
          />
        </div>
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={settings.monotonicLightness}
          onChange={(e) => set('monotonicLightness', e.target.checked)}
        />
        Keep lightness monotonic
      </label>
      <label className="check">
        <input type="checkbox" checked={settings.cvdSafe} onChange={(e) => set('cvdSafe', e.target.checked)} />
        Colour-vision-deficiency safe
      </label>
      <label>
        Control points: {settings.numControlPoints}
        <input
          type="range"
          min={3}
          max={15}
          value={settings.numControlPoints}
          onChange={(e) => set('numControlPoints', +e.target.value)}
        />
      </label>
      <label>
        Candidates: {settings.numCandidates}
        <input
          type="range"
          min={2}
          max={12}
          value={settings.numCandidates}
          onChange={(e) => set('numCandidates', +e.target.value)}
        />
      </label>
      <label>
        Seed
        <input type="number" value={settings.seed} onChange={(e) => set('seed', Math.floor(+e.target.value) || 0)} />
      </label>
    </aside>
  );
}
