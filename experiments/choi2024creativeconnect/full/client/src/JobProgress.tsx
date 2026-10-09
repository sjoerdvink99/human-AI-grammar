import type { JobStep } from '../../shared/types.ts';

export function JobProgress({ steps }: { steps: JobStep[] }) {
  return (
    <ol className="steps">
      {steps.map((s) => (
        <li key={s.name} className={`step step-${s.status}`}>
          <span className="step-icon">{s.status === 'done' ? '✓' : s.status === 'running' ? <span className="spinner" /> : s.status === 'error' ? '!' : '·'}</span>
          <span>{s.label}</span>
          <code>{s.name}</code>
        </li>
      ))}
    </ol>
  );
}
