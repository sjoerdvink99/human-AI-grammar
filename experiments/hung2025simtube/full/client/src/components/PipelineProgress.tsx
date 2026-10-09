import type { Project } from '../../../shared/types.ts';

const ICON: Record<string, string> = { pending: '○', running: '◌', done: '✓', error: '✕', skipped: '–' };

/** Process 1 progress: one row per transformation in the design. */
export function PipelineProgress({ project, onRetry }: { project: Project; onRetry: () => void }) {
  return (
    <section className="card pipeline">
      <h2>{project.status === 'error' ? 'Simulation stopped' : 'Simulating your audience…'}</h2>
      <ol>
        {project.steps.map((s) => (
          <li key={s.key} className={`step ${s.status}`}>
            <span className="icon">{ICON[s.status]}</span>
            <span className="actor" title={`${s.actor} ${s.operation}`}>{s.actor.startsWith('model') ? 'AI' : 'tool'}</span>
            <span className="label">{s.label}</span>
            {s.detail && <span className="detail">{s.detail}</span>}
          </li>
        ))}
      </ol>
      {project.status === 'error' && (
        <>
          <p className="error">{project.error}</p>
          <button className="primary" onClick={onRetry}>Retry simulation</button>
        </>
      )}
    </section>
  );
}
