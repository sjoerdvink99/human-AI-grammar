// tool_5 compose: widget declarations (r10_2 / r14_2) -> widget panel (r12 / r16).
// Human specify on the panel produces widget events (r22 / r23 / r25).
import type { WidgetDecl } from '../../../shared/types';

interface Props {
  widgets: WidgetDecl[];
  values: Record<string, unknown>;
  busy?: boolean;
  onChange: (widgetId: string, value: unknown) => void;
}

export function WidgetPanel({ widgets, values, busy, onChange }: Props) {
  if (!widgets.length) return <div className="muted">The model returned no usable widgets.</div>;
  return (
    <div className={`widget-panel ${busy ? 'busy' : ''}`}>
      {widgets.map((w) => {
        const v = values[w.id] ?? w.default;
        return (
          <label key={w.id} className="widget">
            <span className="widget-label">{w.label}</span>
            {w.type === 'slider' && (
              <span className="slider-row">
                <input type="range" min={w.min} max={w.max} step={w.step} value={Number(v)}
                  onChange={(e) => onChange(w.id, Number(e.target.value))} />
                <output>{Number(v).toLocaleString()}</output>
              </span>
            )}
            {w.type === 'select' && (
              <select value={String(v)} onChange={(e) => {
                const opt = w.options.find((o) => String(o) === e.target.value);
                onChange(w.id, opt ?? e.target.value);
              }}>
                {w.options.map((o) => <option key={String(o)} value={String(o)}>{String(o)}</option>)}
              </select>
            )}
            {w.type === 'color' && <input type="color" value={String(v)} onChange={(e) => onChange(w.id, e.target.value)} />}
            {w.type === 'checkbox' && <input type="checkbox" checked={Boolean(v)} onChange={(e) => onChange(w.id, e.target.checked)} />}
            {w.type === 'text' && <input type="text" value={String(v)} onChange={(e) => onChange(w.id, e.target.value)} />}
          </label>
        );
      })}
    </div>
  );
}

export const defaultValues = (widgets: WidgetDecl[]) => Object.fromEntries(widgets.map((w) => [w.id, w.default]));
