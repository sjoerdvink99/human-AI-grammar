// r16 — (r15: dialogue-act counts) translated to stacked bars per participant.
import { DIALOGUE_ACTS } from '../../shared/types.ts';
import { ACT_COLORS, useWidth } from '../util.ts';
import type { ViewProps } from './ViewsGrid.tsx';

export function DialogueView({ d, participants, color, picked, onPick, hasSpeech }: ViewProps & { hasSpeech: boolean }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const rowH = 30;
  const L = 60;
  const totals = participants.map((p) => d.acts.filter((r) => r.participant === p).reduce((a, r) => a + r.count, 0));
  const max = Math.max(1, ...totals);
  const sx = (v: number) => (v / max) * (w - L - 40);
  return (
    <div className="card" ref={ref}>
      <div className="card-title">Dialogue acts (r16) <span className="hint">utterances per participant</span></div>
      {!hasSpeech ? (
        <div className="placeholder">Run “Transcribe & classify speech” to fill this view.</div>
      ) : (
        <svg width={w} height={participants.length * rowH + 10}>
          {participants.map((p, i) => {
            let acc = 0;
            const on = picked.includes(p);
            return (
              <g key={p} className="pickable" onClick={() => onPick(p)} opacity={picked.length && !on ? 0.4 : 1}>
                <text x={4} y={i * rowH + 20} fontSize={12} fill={color(p)} fontWeight={on ? 700 : 500}>{p}</text>
                {DIALOGUE_ACTS.map((a) => {
                  const c = d.acts.find((r) => r.participant === p && r.act === a)?.count ?? 0;
                  if (!c) return null;
                  const x0 = L + sx(acc);
                  acc += c;
                  return (
                    <rect key={a} x={x0} y={i * rowH + 6} width={sx(c)} height={rowH - 10} fill={ACT_COLORS[a]} stroke="#fff">
                      <title>{`${p}: ${c} ${a}`}</title>
                    </rect>
                  );
                })}
                <text x={L + sx(totals[i]) + 4} y={i * rowH + 20} fontSize={11} fill="#475569">{totals[i]}</text>
              </g>
            );
          })}
        </svg>
      )}
      <div className="legend">
        {DIALOGUE_ACTS.map((a) => (
          <span key={a}><i style={{ background: ACT_COLORS[a] }} /> {a}</span>
        ))}
      </div>
    </div>
  );
}
