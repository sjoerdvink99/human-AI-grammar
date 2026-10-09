import type { LightnessProfile, Settings } from '../types';

function Slider(props: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; fmt?: (v: number) => string }) {
  return (
    <label className="field">
      <span>{props.label} <b>{props.fmt ? props.fmt(props.value) : props.value}</b></span>
      <input type="range" min={props.min} max={props.max} step={props.step} value={props.value} onChange={(e) => props.onChange(Number(e.target.value))} />
    </label>
  );
}

/** settings_1: optimisation settings (P1 [human specify] includes adjusting these). */
export function SettingsPanel({ settings, onChange }: { settings: Settings; onChange: (s: Settings) => void }) {
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => onChange({ ...settings, [k]: v });
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  return (
    <div className="panel compact">
      <h2>Optimisation settings</h2>
      <label className="field">
        <span>Lightness profile</span>
        <div className="seg">
          {(['increasing', 'decreasing', 'diverging', 'free'] as LightnessProfile[]).map((p) => (
            <button key={p} className={settings.lightnessProfile === p ? 'on' : ''} onClick={() => set('lightnessProfile', p)}>{p}</button>
          ))}
        </div>
      </label>
      <Slider label="Min L*" value={settings.lMin} min={0} max={60} step={1} onChange={(v) => set('lMin', Math.min(v, settings.lMax - 20))} />
      <Slider label="Max L*" value={settings.lMax} min={40} max={100} step={1} onChange={(v) => set('lMax', Math.max(v, settings.lMin + 20))} />
      <Slider label="Max chroma" value={settings.maxChroma} min={10} max={130} step={1} onChange={(v) => set('maxChroma', v)} />
      <Slider label="Smoothness" value={settings.smoothness} min={0} max={1} step={0.05} fmt={pct} onChange={(v) => set('smoothness', v)} />
      <Slider label="Uniformity" value={settings.uniformity} min={0} max={1} step={0.05} fmt={pct} onChange={(v) => set('uniformity', v)} />
      <Slider label="Control points" value={settings.controlPoints} min={4} max={14} step={1} onChange={(v) => set('controlPoints', v)} />
      <Slider label="Annealing iterations" value={settings.iterations} min={500} max={10000} step={500} onChange={(v) => set('iterations', v)} />
      <Slider label="Suggestions" value={settings.suggestions} min={2} max={12} step={1} onChange={(v) => set('suggestions', v)} />
    </div>
  );
}
