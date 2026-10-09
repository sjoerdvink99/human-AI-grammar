// r25 — snapshot of one moment (output of tool_2 execute in P11).
import type { SessionState } from '../../shared/types.ts';
import type { MomentModel } from '../../shared/tool2.ts';
import { ACT_COLORS, fmtTime, useWidth } from '../util.ts';
import { FloorPlanSvg } from './MapView.tsx';

export function MomentView({ m, s, color }: { m: MomentModel | null; s: SessionState; color: (p: string) => string }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  return (
    <div className="card moment" ref={ref}>
      <div className="card-title">Moment snapshot (r25){m && ` · ${fmtTime(m.time)}`}</div>
      {!m ? (
        <div className="placeholder">Pick a moment or utterance in the selection detail.</div>
      ) : (
        <>
          <FloorPlanSvg floorPlan={s.floorPlan} width={Math.min(w, 420)}>
            {(sx, sy) =>
              m.positions.map((p) => (
                <g key={p.participant}>
                  {p.speaking && <circle cx={sx(p.x)} cy={sy(p.y)} r={18} fill="none" stroke={color(p.participant)} strokeWidth={3} opacity={0.6} />}
                  <circle cx={sx(p.x)} cy={sy(p.y)} r={9} fill={color(p.participant)} stroke="#fff" strokeWidth={2} />
                  <text x={sx(p.x) + 12} y={sy(p.y) - 10} fontSize={12} fontWeight={600} fill="#0f172a">{p.participant}</text>
                </g>
              ))
            }
          </FloorPlanSvg>
          {m.utterance && (
            <blockquote>
              <b style={{ color: color(m.utterance.participant) }}>{m.utterance.participant}</b>{' '}
              <span className="act" style={{ background: ACT_COLORS[m.utterance.act] }}>{m.utterance.act}</span>
              <div>“{m.utterance.text}”</div>
            </blockquote>
          )}
          <div className="hint">
            Speaking now: {m.positions.filter((p) => p.speaking).map((p) => p.participant).join(', ') || 'nobody'}
            {!m.utterance && m.activeUtterances.length > 0 && ` · “${m.activeUtterances.map((u) => u.text).join('” “')}”`}
          </div>
        </>
      )}
    </div>
  );
}
