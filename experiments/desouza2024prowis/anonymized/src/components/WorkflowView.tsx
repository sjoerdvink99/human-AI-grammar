// r5 workflow — artifact graph drawn as a layered DAG, member nodes coloured by r17 job status.
import type { JobRecord, JobState, WorkflowGraph } from '../../shared/types.ts';

const STATUS_COLOR: Record<string, string> = {
  queued: '#b8c0cc',
  running: '#2a6fdb',
  paused: '#bf9a19',
  done: '#19a979',
  cancelled: '#8a8f98',
  failed: '#d0342c',
};

export function WorkflowView({ workflow, jobs, states }: { workflow: WorkflowGraph; jobs: JobRecord[]; states: Record<string, JobState> }) {
  const layers: string[][] = [['terrain'], ['regions'], ['sample'], workflow.nodes.filter((n) => n.kind === 'member').map((n) => n.id), ['collect']];
  const width = 360;
  const rowH = 44;
  const pos: Record<string, { x: number; y: number }> = {};
  layers.forEach((ids, li) => ids.forEach((id, i) => (pos[id] = { x: ((i + 0.5) / ids.length) * width, y: 18 + li * rowH })));
  const byId = Object.fromEntries(workflow.nodes.map((n) => [n.id, n]));
  const jobOfMember = (m?: number) => jobs.find((j) => j.member === m);
  return (
    <svg viewBox={`0 0 ${width} ${layers.length * rowH}`} width="100%" className="workflow">
      {workflow.edges.map(([a, b]) => (
        <line key={a + b} x1={pos[a].x} y1={pos[a].y} x2={pos[b].x} y2={pos[b].y} stroke="#c8cdd6" />
      ))}
      {workflow.nodes.map((n) => {
        const p = pos[n.id];
        if (n.kind === 'member') {
          const job = jobOfMember(n.member);
          const st = job ? states[job.jobId] : undefined;
          return (
            <g key={n.id}>
              <circle cx={p.x} cy={p.y} r={9} fill={STATUS_COLOR[st?.status ?? 'queued']} />
              {st && st.status === 'running' && (
                <circle cx={p.x} cy={p.y} r={12} fill="none" stroke="#2a6fdb" strokeWidth={2} strokeDasharray={`${st.progress * 75} 75`} transform={`rotate(-90 ${p.x} ${p.y})`} />
              )}
              <title>{`${n.label}${job ? ` — ${job.jobId}: ${st?.status} ${Math.round((st?.progress ?? 0) * 100)}%` : ''}`}</title>
            </g>
          );
        }
        return (
          <g key={n.id}>
            <rect x={p.x - 130} y={p.y - 12} width={260} height={24} rx={6} fill="#fff" stroke="#9aa3b1" />
            <text x={p.x} y={p.y + 4} textAnchor="middle" className="tick">
              {byId[n.id].label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export { STATUS_COLOR };
