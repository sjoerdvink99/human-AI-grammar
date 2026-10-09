// r28 pipeline panel (composed by tool_5 from r29). Toggling a step is the categorical r33.
import type { Pipeline } from '../../../shared/types';
import { describeTransform } from '../tools/pipeline';

export function PipelinePanel({ pipeline, onToggle }: { pipeline: Pipeline; onToggle: (stepId: string) => void }) {
  if (!pipeline.steps.length) return <div className="muted">Pipeline is empty — all rows are shown.</div>;
  return (
    <ol className="pipeline">
      {pipeline.steps.map((s) => (
        <li key={s.id} className={s.enabled ? '' : 'disabled'}>
          <button className={`toggle ${s.enabled ? 'on' : 'off'}`} onClick={() => onToggle(s.id)} title="Turn this step on or off">
            {s.enabled ? 'On' : 'Off'}
          </button>
          <code>{describeTransform(s.transform)}</code>
          <span className="muted small">from {s.sourceWidget}</span>
        </li>
      ))}
    </ol>
  );
}
