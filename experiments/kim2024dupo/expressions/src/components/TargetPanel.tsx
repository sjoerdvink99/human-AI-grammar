// P2 · [human specify]: target_device + constraints.
import type { Constraints, OperationFamily, TargetDevice } from '../types';
import { DEVICES } from '../engine/design';

interface Props {
  device: TargetDevice;
  constraints: Constraints;
  onDevice: (d: TargetDevice) => void;
  onConstraints: (c: Constraints) => void;
  onExplore: () => void;
  disabled: boolean;
  busy: boolean;
}

const FAMILY_LABELS: Record<OperationFamily, string> = {
  transpose: 'Transpose axes', axis: 'Axis labels', legend: 'Legend', title: 'Title',
  layout: 'Aspect ratio', data: 'Reduce / aggregate data', mark: 'Mark styling', text: 'Text size',
};

export function TargetPanel({ device, constraints, onDevice, onConstraints, onExplore, disabled, busy }: Props) {
  const preset = DEVICES.findIndex((d) => d.name === device.name);
  return (
    <section className="panel">
      <h2><span className="step">2</span> Target device &amp; constraints</h2>
      <label>Device
        <select value={preset} onChange={(e) => { const d = DEVICES[Number(e.target.value)]; onDevice(d ?? { ...device, name: 'Custom' }); }}>
          {DEVICES.map((d, i) => <option key={d.name} value={i}>{d.name} — {d.width}×{d.height}</option>)}
          <option value={-1}>Custom</option>
        </select>
      </label>
      <span className="row">
        <input type="number" value={device.width} onChange={(e) => onDevice({ ...device, name: 'Custom', width: Number(e.target.value) })} />
        ×<input type="number" value={device.height} onChange={(e) => onDevice({ ...device, name: 'Custom', height: Number(e.target.value) })} />
        px
      </span>
      <div className="grid2">
        <label>Max changes per suggestion
          <input type="number" min={1} max={4} value={constraints.maxChanges}
            onChange={(e) => onConstraints({ ...constraints, maxChanges: Math.min(4, Math.max(1, Number(e.target.value))), version: constraints.version + 1 })} />
        </label>
        <label>Suggestions shown
          <input type="number" min={1} max={12} value={constraints.suggestions}
            onChange={(e) => onConstraints({ ...constraints, suggestions: Math.min(12, Math.max(1, Number(e.target.value))), version: constraints.version + 1 })} />
        </label>
      </div>
      <fieldset>
        <legend>Allowed adaptations</legend>
        {(Object.keys(FAMILY_LABELS) as OperationFamily[]).map((f) => (
          <label key={f} className="check">
            <input type="checkbox" checked={constraints.allowed[f]}
              onChange={(e) => onConstraints({ ...constraints, allowed: { ...constraints.allowed, [f]: e.target.checked }, version: constraints.version + 1 })} />
            {FAMILY_LABELS[f]}
          </label>
        ))}
      </fieldset>
      {constraints.excludedRules.length > 0 && (
        <div className="excluded">
          <div className="muted">Excluded rules (from hidden suggestions) · constraints v{constraints.version}</div>
          {constraints.excludedRules.map((a) => (
            <span key={a} className="chip">
              <code>{a}</code>
              <button title="Allow again" onClick={() => onConstraints({ ...constraints, excludedRules: constraints.excludedRules.filter((x) => x !== a), version: constraints.version + 1 })}>×</button>
            </span>
          ))}
        </div>
      )}
      <button className="primary" disabled={disabled || busy} onClick={onExplore}>{busy ? 'Exploring…' : 'Explore responsive designs'}</button>
    </section>
  );
}
