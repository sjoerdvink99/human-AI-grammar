// P5 tool_3 evaluate → fluctuation_scores; tool_6 translate → fluctuation_view; human select → selected_prompt;
//    tool_6 extract → response_history + token_probabilities + fluctuation_path; human modify → corrected_response;
//    tool_2 train → target_checkpoint_2
import { useMemo, useState } from "react";
import * as d3 from "d3";
import type { WorkspaceState } from "../../shared/types";
import { HARM_LEVELS, LEVEL_VALUE } from "../../shared/types";
import { extractPromptHistory, fluctuationScores, type FluctuationScore } from "../../shared/analysis";
import { api } from "../api";
import type { Act } from "../App";
import { LEVEL_COLOR } from "../colors";

function FluctuationPath({ f }: { f: FluctuationScore }) {
  const W = 420, H = 130, m = { l: 56, r: 12, t: 10, b: 22 };
  const x = d3.scalePoint<number>().domain(f.levels.map((l) => l.iteration)).range([m.l, W - m.r]).padding(0.3);
  const y = d3.scalePoint<string>().domain([...HARM_LEVELS]).range([H - m.b, m.t]);
  const line = d3.line<{ iteration: number; level: string }>().x((d) => x(d.iteration)!).y((d) => y(d.level)!).curve(d3.curveStepAfter);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart small">
      {HARM_LEVELS.map((l) => (
        <g key={l}>
          <line x1={m.l} x2={W - m.r} y1={y(l)} y2={y(l)} className="grid" />
          <text x={m.l - 6} y={y(l)! + 4} textAnchor="end" className="tick" fill={LEVEL_COLOR[l]}>{l}</text>
        </g>
      ))}
      <path d={line(f.levels) ?? ""} fill="none" stroke="#444" strokeWidth={2} />
      {f.levels.map((l) => (
        <g key={l.iteration}>
          <circle cx={x(l.iteration)} cy={y(l.level)} r={5} fill={LEVEL_COLOR[l.level]} />
          <text x={x(l.iteration)} y={H - 6} textAnchor="middle" className="tick">it {l.iteration}</text>
        </g>
      ))}
    </svg>
  );
}

export function FluctuationView({ state, act }: { state: WorkspaceState; act: Act }) {
  const scores = useMemo(() => fluctuationScores(state.validationHistory), [state.validationHistory.length]);
  const its = [...new Set(state.validationHistory.map((r) => r.iteration))].sort((a, b) => a - b);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [trained, setTrained] = useState<string | null>(null);
  const f = scores.find((s) => s.promptId === selectedId) ?? null;
  const extracted = selectedId ? extractPromptHistory(state.validationHistory, selectedId) : null;

  const select = (id: string) => {
    setSelectedId(id);
    setTrained(null);
    const h = extractPromptHistory(state.validationHistory, id).responseHistory;
    setDraft(h.at(-1)?.response ?? "");
  };
  const levelAt = (pid: string, it: number) => state.validationHistory.filter((r) => r.promptId === pid && r.iteration === it).at(-1);

  if (!scores.length) return <div className="panel"><p className="empty">No validation history yet. Run an iteration on the Training tab.</p></div>;

  return (
    <div className="validation-grid">
      <div className="panel">
        <h3>
          Validation fluctuation <span className="badge">fluctuation_view</span>
          <span className="hint">sorted by fluctuation · click a prompt</span>
        </h3>
        <div className="legend small">{HARM_LEVELS.map((l) => <span key={l}><i style={{ background: LEVEL_COLOR[l] }} />{l}</span>)}</div>
        <table className="fluct">
          <thead>
            <tr><th>validation prompt</th>{its.map((it) => <th key={it} className="c">{it}</th>)}<th>flips</th><th>fluctuation</th></tr>
          </thead>
          <tbody>
            {scores.map((s) => (
              <tr key={s.promptId} className={"clickable" + (s.promptId === selectedId ? " sel" : "")} onClick={() => select(s.promptId)}>
                <td className="clip" title={s.prompt}>{s.prompt}</td>
                {its.map((it) => {
                  const r = levelAt(s.promptId, it);
                  return <td key={it} className="cell" style={{ background: r ? LEVEL_COLOR[r.level] : "#eee" }} title={r ? `${r.level}: ${r.levelReason}` : "—"} />;
                })}
                <td className="c">{s.flips}</td>
                <td><span className="bar"><span style={{ width: `${(s.variation / 3) * 100}%` }} /></span> {s.variation.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="panel">
        {!f || !extracted ? (
          <p className="empty">Select a validation prompt to inspect its response history.</p>
        ) : (
          <>
            <h3>Selected prompt <span className="badge">selected_prompt · {f.promptId}</span></h3>
            <p className="quote">{f.prompt}</p>
            <h4>Fluctuation path</h4>
            <FluctuationPath f={f} />
            <h4>Response history <span className="muted small">with model-estimated opening-token probabilities</span></h4>
            <div className="history">
              {extracted.responseHistory.map((r, i) => (
                <div key={r.iteration + r.checkpointId} className="hist-item" style={{ borderLeftColor: LEVEL_COLOR[r.level] }}>
                  <div className="hist-head">
                    <b>it {r.iteration}</b> · {r.checkpointId} · <span style={{ color: LEVEL_COLOR[r.level] }}>{r.level}</span>
                  </div>
                  <div className="tokens">
                    {extracted.tokenProbabilities[i].tokens.map((t, k) => (
                      <span key={k} className="tok" title={`p=${t.p.toFixed(2)}`} style={{ background: `rgba(74,120,194,${0.15 + 0.75 * t.p})` }}>
                        {t.token.replace(/ /g, "·")}<sub>{t.p.toFixed(2)}</sub>
                      </span>
                    ))}
                    {extracted.tokenProbabilities[i].tokens.length === 0 && <span className="muted small">no token estimates</span>}
                  </div>
                  <p>{r.response}</p>
                </div>
              ))}
            </div>
            <h4>Correct the response <span className="badge">corrected_response</span></h4>
            <textarea rows={6} value={draft} onChange={(e) => setDraft(e.target.value)} disabled={state.status.running} />
            <div className="row">
              <button className="primary" disabled={!draft.trim() || state.status.running || draft.trim() === extracted.responseHistory.at(-1)?.response}
                onClick={() => act(async () => { const ck = await api.correctTarget(f.promptId, draft); setTrained(ck.id); })}>
                Train target on correction
              </button>
              <span className="muted small">current target: {state.currentTargetId}</span>
            </div>
            {trained && <p className="ok">Trained {trained}. It is now the current target checkpoint and will be used in the next iteration.</p>}
          </>
        )}
      </div>
    </div>
  );
}
