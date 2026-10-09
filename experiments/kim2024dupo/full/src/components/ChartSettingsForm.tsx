// Process 1: [human specify] chart_settings_1 -> [tool_1 execute] source_design_1.
import { useStore } from '../state/store';
import type { Aggregate, ChartSettings, ChartType, LegendOrient } from '../types';

const CHART_TYPES: ChartType[] = ['bar', 'line', 'area', 'point'];

export function ChartSettingsForm() {
  const dataset = useStore((s) => s.dataset);
  const settings = useStore((s) => s.settings);
  const setSettings = useStore((s) => s.setSettings);
  const createSource = useStore((s) => s.createSource);
  const hasSource = useStore((s) => s.artboards.some((a) => a.kind === 'source'));
  if (!dataset || !settings) return null;

  const up = (p: Partial<ChartSettings>) => setSettings({ ...settings, ...p });
  const cols = dataset.columns;
  const xValues = [...new Set(dataset.rows.map((r) => String(r[settings.x])))];

  return (
    <section className="panel">
      <h3>Chart settings</h3>
      <div className="seg">
        {CHART_TYPES.map((t) => (
          <button key={t} className={settings.chartType === t ? 'on' : ''} onClick={() => up({ chartType: t })}>
            {t}
          </button>
        ))}
      </div>
      <label>
        X field
        <select value={settings.x} onChange={(e) => up({ x: e.target.value, annotations: [] })}>
          {cols.map((c) => (
            <option key={c.name}>{c.name}</option>
          ))}
        </select>
      </label>
      <label>
        Y field (measure)
        <select value={settings.y} onChange={(e) => up({ y: e.target.value })}>
          {cols.filter((c) => c.type === 'quantitative').map((c) => (
            <option key={c.name}>{c.name}</option>
          ))}
        </select>
      </label>
      <label>
        Aggregate
        <select value={settings.aggregate} onChange={(e) => up({ aggregate: e.target.value as Aggregate })}>
          {['sum', 'mean', 'count', 'none'].map((a) => (
            <option key={a}>{a}</option>
          ))}
        </select>
      </label>
      <label>
        Color field
        <select value={settings.color ?? ''} onChange={(e) => up({ color: e.target.value || null })}>
          <option value="">(none)</option>
          {cols.filter((c) => c.type === 'nominal' && c.name !== settings.x).map((c) => (
            <option key={c.name}>{c.name}</option>
          ))}
        </select>
      </label>
      {settings.color && (
        <label>
          Legend
          <select value={settings.legendOrient} onChange={(e) => up({ legendOrient: e.target.value as LegendOrient })}>
            {['right', 'top', 'bottom', 'left'].map((o) => (
              <option key={o}>{o}</option>
            ))}
          </select>
        </label>
      )}
      <label>
        Title
        <input value={settings.title} onChange={(e) => up({ title: e.target.value })} />
      </label>
      <div className="row">
        <label>
          Width
          <input type="number" value={settings.width} min={200} max={1200} onChange={(e) => up({ width: Number(e.target.value) })} />
        </label>
        <label>
          Height
          <input type="number" value={settings.height} min={150} max={900} onChange={(e) => up({ height: Number(e.target.value) })} />
        </label>
      </div>
      <h4>Annotations</h4>
      {settings.annotations.map((a, i) => (
        <div className="row" key={i}>
          <input
            placeholder="Annotation text"
            value={a.text}
            onChange={(e) => up({ annotations: settings.annotations.map((b, j) => (j === i ? { ...b, text: e.target.value } : b)) })}
          />
          <select
            value={a.x}
            onChange={(e) => up({ annotations: settings.annotations.map((b, j) => (j === i ? { ...b, x: e.target.value } : b)) })}
          >
            {xValues.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
          <button className="icon" title="Remove" onClick={() => up({ annotations: settings.annotations.filter((_, j) => j !== i) })}>
            ×
          </button>
        </div>
      ))}
      <button className="btn small ghost" onClick={() => up({ annotations: [...settings.annotations, { text: '', x: xValues[0] }] })}>
        + Add annotation
      </button>
      <button className="btn primary block" onClick={() => (!hasSource || confirm('Replace the current source and all artboards?')) && createSource()}>
        {hasSource ? 'Recreate visualization' : 'Create visualization'}
      </button>
    </section>
  );
}
