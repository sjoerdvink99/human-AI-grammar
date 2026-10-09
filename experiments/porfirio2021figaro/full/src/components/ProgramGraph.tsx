// Node-link view of the interaction_program state machine.
import { behaviorKey, triggerKey, type InteractionProgram } from "../../shared/types.ts";
import { formatConditions } from "../tools/synthesis.ts";

export function ProgramGraph({ program, current }: { program: InteractionProgram; current?: string }) {
  const W = 640;
  const H = Math.max(320, 120 + program.states.length * 30);
  const cx = W / 2, cy = H / 2;
  const R = Math.min(W, H) / 2 - 70;
  const pos = new Map(
    program.states.map((s, i) => {
      const a = (i / program.states.length) * Math.PI * 2 - Math.PI / 2;
      return [s.id, program.states.length === 1 ? { x: cx, y: cy } : { x: cx + Math.cos(a) * R, y: cy + Math.sin(a) * R }];
    }),
  );
  return (
    <div className="graph-wrap">
      <svg viewBox={`0 0 ${W} ${H}`} className="graph">
        <defs>
          <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" fill="#555" />
          </marker>
        </defs>
        {program.transitions.map((t, i) => {
          const a = pos.get(t.from)!, b = pos.get(t.to)!;
          const cond = formatConditions(t.conditions);
          const title = `${triggerKey(t.trigger)}${cond ? ` [${cond}]` : ""} / ${t.behaviors.map(behaviorKey).join("; ")}`;
          if (t.from === t.to) {
            const lx = a.x, ly = a.y - 30;
            return (
              <g key={t.id}>
                <path d={`M${a.x - 10},${a.y - 24} C${a.x - 50},${a.y - 90} ${a.x + 50},${a.y - 90} ${a.x + 10},${a.y - 24}`} fill="none" stroke="#555" markerEnd="url(#arrow)" />
                <text x={lx} y={ly - 46} className="edge-label" textAnchor="middle"><title>{title}</title>{triggerKey(t.trigger)}</text>
              </g>
            );
          }
          const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
          const nx = -(b.y - a.y), ny = b.x - a.x;
          const nl = Math.hypot(nx, ny) || 1;
          const bend = 28 + (i % 3) * 10;
          const qx = mx + (nx / nl) * bend, qy = my + (ny / nl) * bend;
          const d = Math.hypot(b.x - qx, b.y - qy) || 1;
          const ex = b.x - ((b.x - qx) / d) * 26, ey = b.y - ((b.y - qy) / d) * 26;
          const d0 = Math.hypot(qx - a.x, qy - a.y) || 1;
          const sx = a.x + ((qx - a.x) / d0) * 26, sy = a.y + ((qy - a.y) / d0) * 26;
          return (
            <g key={t.id}>
              <path d={`M${sx},${sy} Q${qx},${qy} ${ex},${ey}`} fill="none" stroke="#555" markerEnd="url(#arrow)" />
              <text x={qx} y={qy} className="edge-label" textAnchor="middle"><title>{title}</title>{triggerKey(t.trigger)}</text>
            </g>
          );
        })}
        {program.states.map((s) => {
          const p = pos.get(s.id)!;
          return (
            <g key={s.id}>
              <circle cx={p.x} cy={p.y} r={24} className={`node ${s.id === current ? "current" : ""} ${s.id === program.initial ? "initial" : ""}`}>
                <title>{s.label}</title>
              </circle>
              <text x={p.x} y={p.y + 4} textAnchor="middle" className="node-label">{s.id}</text>
            </g>
          );
        })}
      </svg>
      {program.interrupts.length > 0 && (
        <div className="interrupts">
          <strong>Interrupts (any state)</strong>
          <ul>
            {program.interrupts.map((i) => (
              <li key={i.id}>
                <code>{triggerKey(i.trigger)}</code> → {i.behaviors.map(behaviorKey).join("; ")} →{" "}
                <em>{i.then === "resume" ? "resume previous state" : `go to ${i.then}`}</em>
              </li>
            ))}
          </ul>
        </div>
      )}
      <table className="table small">
        <thead><tr><th>from</th><th>trigger</th><th>conditions</th><th>robot behaviour</th><th>to</th><th>scenes</th></tr></thead>
        <tbody>
          {program.transitions.map((t) => (
            <tr key={t.id} className={t.from === current ? "hl" : ""}>
              <td>{t.from}</td>
              <td><code>{triggerKey(t.trigger)}</code></td>
              <td><code>{formatConditions(t.conditions) || "—"}</code></td>
              <td>{t.behaviors.map(behaviorKey).join("; ")}</td>
              <td>{t.to}</td>
              <td>{t.support.length}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
