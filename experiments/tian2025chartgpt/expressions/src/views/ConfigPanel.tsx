// Process 4: specification -> configuration (tool_2 translate), human_2 modify, -> specification -> chart.
import { useState } from 'react';
import type { Channel, ChartConfig, FieldType, Mark, TableContext } from '../../shared/types.ts';
import { MARKS } from '../../shared/types.ts';
import { fieldsAfterTransform } from '../../shared/spec.ts';

const MARK_LABEL: Record<Mark, string> = { bar: 'Bar', line: 'Line', point: 'Scatter', area: 'Area', arc: 'Pie', rect: 'Heatmap', tick: 'Strip' };
const TYPES: FieldType[] = ['quantitative', 'nominal', 'ordinal', 'temporal'];
const SCHEMES = ['tableau10', 'category10', 'set2', 'dark2', 'blues', 'viridis', 'orangered'];

export function ConfigPanel({ initial, tableContext, onChange }: { initial: ChartConfig; tableContext: TableContext; onChange: (c: ChartConfig) => void }) {
  const [cfg, setCfg] = useState<ChartConfig>(initial);
  const fields = fieldsAfterTransform(tableContext, cfg.transform);

  const set = (patch: Partial<ChartConfig>) => {
    const next = { ...cfg, ...patch };
    setCfg(next);
    onChange(next);
  };

  const channel = (key: 'x' | 'y' | 'color' | 'theta') => {
    const c = cfg[key];
    return (
      <div className="cfg-row" key={key}>
        <span className="cfg-label">{key}</span>
        <select
          value={c?.field ?? ''}
          onChange={(e) => {
            const f = fields.find((x) => x.name === e.target.value);
            set({ [key]: f ? ({ field: f.name, type: c?.field === f.name ? c.type : f.type } as Channel) : null } as Partial<ChartConfig>);
          }}
        >
          <option value="">(none)</option>
          {fields.map((f) => (
            <option key={f.name}>{f.name}</option>
          ))}
        </select>
        <select disabled={!c} value={c?.type ?? ''} onChange={(e) => c && set({ [key]: { ...c, type: e.target.value as FieldType } } as Partial<ChartConfig>)}>
          {!c && <option value="" />}
          {TYPES.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </div>
    );
  };

  return (
    <div className="card config">
      <div className="row between">
        <strong>Configuration</strong>
        <span className="muted small">changes apply immediately</span>
      </div>
      <div className="cfg-row">
        <span className="cfg-label">title</span>
        <input value={cfg.title} onChange={(e) => set({ title: e.target.value })} />
      </div>
      <div className="segmented wrap">
        {MARKS.map((m) => (
          <button key={m} className={cfg.mark === m ? 'active' : ''} onClick={() => set({ mark: m })}>
            {MARK_LABEL[m]}
          </button>
        ))}
      </div>
      {cfg.mark === 'arc' ? [channel('theta'), channel('color')] : [channel('x'), channel('y'), channel('color')]}
      {cfg.mark !== 'arc' && (
        <div className="cfg-row">
          <span className="cfg-label">sort x</span>
          <select value={cfg.sortX} onChange={(e) => set({ sortX: e.target.value as ChartConfig['sortX'] })}>
            <option value="none">default</option>
            <option value="ascending">x ascending</option>
            <option value="descending">x descending</option>
            <option value="by-y-ascending">by y, ascending</option>
            <option value="by-y-descending">by y, descending</option>
          </select>
        </div>
      )}
      <div className="cfg-row">
        <span className="cfg-label">colors</span>
        <select value={cfg.colorScheme} onChange={(e) => set({ colorScheme: e.target.value })}>
          {SCHEMES.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </div>
      <div className="cfg-row">
        <span className="cfg-label">width</span>
        <input type="range" min={160} max={640} step={10} value={cfg.width} onChange={(e) => set({ width: Number(e.target.value) })} />
        <span className="small muted">{cfg.width}</span>
      </div>
      <div className="cfg-row">
        <span className="cfg-label">height</span>
        <input type="range" min={120} max={480} step={10} value={cfg.height} onChange={(e) => set({ height: Number(e.target.value) })} />
        <span className="small muted">{cfg.height}</span>
      </div>
      {cfg.transform.length > 0 && (
        <details>
          <summary className="small muted">data transforms (from the steps)</summary>
          <pre className="code">{JSON.stringify(cfg.transform, null, 2)}</pre>
        </details>
      )}
    </div>
  );
}
