import type { ProjectView } from '../api';

const LABELS = {
  p1: 'Process 1 · steps & thumbnails',
  p2: 'Process 2 · objects & regions',
  p3: 'Process 3 · step–object links & dependencies',
} as const;

export default function PipelineStatus({
  project,
  onRegenerate,
}: {
  project: ProjectView;
  onRegenerate: (which: 'p1' | 'p2') => void;
}) {
  const allDone = Object.values(project.processes).every((p) => p.status === 'done');
  return (
    <div className={`pipeline ${allDone ? 'compact' : ''}`}>
      {(Object.keys(LABELS) as (keyof typeof LABELS)[]).map((k) => {
        const s = project.processes[k];
        return (
          <div key={k} className={`proc ${s.status}`}>
            <span className="dot" />
            <b>{LABELS[k]}</b>
            <span className="msg">{s.status === 'running' ? s.message : s.status === 'error' ? `Failed: ${s.message}` : s.message}</span>
            {k !== 'p3' && !project.running && (s.status === 'done' || s.status === 'error') && (
              <button className="small" onClick={() => onRegenerate(k)}>
                {s.status === 'error' ? 'Retry' : 'Regenerate'}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
