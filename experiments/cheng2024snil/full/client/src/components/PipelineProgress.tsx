// Progress of process 2's transformations (generative steps show loading state).
import type { Job } from '../api.ts';

const ALL = [
  ['model_1 extract', 'extract entities'],
  ['tool_2 decompose', 'decompose into propositions'],
  ['model_2 assign', 'classify topic and task'],
  ['tool_4 extract', 'retrieve evidence'],
  ['tool_3 extract', 'read clip times (OCR)'],
  ['tool_4 match', 'align clips to events'],
  ['tool_4 select', 'select narrative template'],
  ['tool_4 compose', 'compose episode outline'],
  ['model_3 generate', 'write episode descriptions and titles'],
  ['tool_5 extract', 'derive data facts'],
  ['tool_5 execute', 'compute chart tables'],
  ['tool_5 translate', 'render charts'],
  ['model_3 generate', 'write episode texts'],
  ['tool_5 compose', 'compose news'],
];

export default function PipelineProgress({ job }: { job: Job }) {
  return (
    <section className="panel">
      <h3>Pipeline</h3>
      <ol className="steps">
        {ALL.map(([actor, step], i) => {
          const s = job.steps[i];
          const state = s?.state ?? (job.status === 'error' ? 'skipped' : 'pending');
          return (
            <li key={i} className={`step ${state}`}>
              <span className={`actor ${actor.split(' ')[0].replace(/_\d/, '')}`}>{actor}</span>
              <span className="step-name">{step}</span>
              <span className="muted small">{s?.state === 'done' ? `${(s.ms! / 1000).toFixed(1)}s` : s?.state === 'running' ? '…' : ''}</span>
            </li>
          );
        })}
      </ol>
      {job.error && <p className="error small">{job.error}</p>}
    </section>
  );
}
