import type { Analytics, Session } from '../../../server/types.ts';
import { WardPlan } from './WardPlan.tsx';

/** tool_2 [compose] output ward_map_1: where each student stood (dots) and spoke (ringed dots). */
export function WardMap({ a, session }: { a: Analytics; session: Session }) {
  const color = Object.fromEntries(session.students.map((s) => [s.id, s.color]));
  const quiet = a.wardMap.filter((p) => !p.speaking);
  const loud = a.wardMap.filter((p) => p.speaking);
  return (
    <div>
      <WardPlan layout={session.layout}>
        {quiet.map((p, i) => (
          <circle key={'q' + i} cx={p.x} cy={p.y} r={0.05} fill={color[p.student]} opacity={0.25} />
        ))}
        {loud.map((p, i) => (
          <circle key={'l' + i} cx={p.x} cy={p.y} r={0.13} fill={color[p.student]} stroke="#212529" strokeWidth={0.025} opacity={0.75} />
        ))}
      </WardPlan>
      <div className="legend">
        {session.students.map((s) => (
          <span key={s.id}><i style={{ background: s.color }} />{s.name}</span>
        ))}
        <span><i className="dot-small" /> position</span>
        <span><i className="dot-ring" /> speaking</span>
      </div>
    </div>
  );
}
