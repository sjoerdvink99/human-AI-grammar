// [human specify] approximate_mode_1 (process 6) and a log of the perturbation loop.
import type { ApproxStep } from '../approximate';

export function ApproximatePanel({ enabled, maxSteps, onToggle, onMaxSteps, steps, stage, canRun }: {
  enabled: boolean;
  maxSteps: number;
  onToggle: (on: boolean) => void;
  onMaxSteps: (n: number) => void;
  steps: ApproxStep[];
  stage: string | null;
  canRun: boolean;
}) {
  return (
    <div className="panel approximate">
      <h4>Approximate search</h4>
      <label className="switch">
        <input type="checkbox" checked={enabled} disabled={!canRun && !enabled} onChange={(e) => onToggle(e.target.checked)} />
        Enable approximate search
      </label>
      <label className="num">
        max steps <input type="number" min={1} max={8} value={maxSteps} onChange={(e) => onMaxSteps(Math.max(1, Number(e.target.value)))} />
      </label>
      <p className="hint">Repeatedly removes a lowest-degree node from the query and retrieves additional graphs, until the max steps or the pattern becomes disconnected.</p>
      {stage && <p className="stage"><span className="spinner" /> {stage}</p>}
      {steps.length > 0 && (
        <ol className="steps">
          {steps.map((s) => (
            <li key={s.step}>
              step {s.step}: removed node {s.removed.id} ({s.removed.label}) →{' '}
              {s.connected ? `${s.query.nodes.length} nodes, +${s.newCount ?? '…'} graphs` : 'pattern disconnected, stopped'}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
