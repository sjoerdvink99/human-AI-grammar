import { useState } from 'react';
import type { Criterion, EvaluationSession, PromptTemplate } from '../../../shared/types';
import { useApp } from '../App';
import { COLORS } from '../components/charts';

/** historical_item (selection record) */
type HistoricalItem = { sessionId: string; kind: 'prompt'; id: 'A' | 'B' } | { sessionId: string; kind: 'criterion'; id: string };

/** Process 14, tool_1 extract: the definition of a prompt or criterion as it was at evaluation time. */
export function extractHistoricalDefinition(sessions: EvaluationSession[], item: HistoricalItem): PromptTemplate | Criterion | undefined {
  const s = sessions.find((x) => x.id === item.sessionId);
  if (!s) return undefined;
  return item.kind === 'prompt' ? s.promptTemplates.find((p) => p.id === item.id) : s.criteria.find((c) => c.id === item.id);
}

/** Groups versions by identity so changes over time line up in one row. */
function rowsOf(sessions: EvaluationSession[]) {
  const criteria = new Map<string, string>();
  for (const s of sessions) for (const c of s.criteria) criteria.set(c.id, c.name);
  return [...criteria.entries()].map(([id, name]) => ({ id, name }));
}

/** Process 14: evaluation_history visualisation and inspection. */
export function HistoryView() {
  const { ws, update, editable } = useApp();
  const sessions = ws.sessions;
  const [item, setItem] = useState<HistoricalItem | null>(null);
  const def = item ? extractHistoricalDefinition(sessions, item) : undefined;
  const criteriaRows = rowsOf(sessions);

  if (!sessions.length) return <div className="page empty">No sessions yet. Every completed round in the Workspace is recorded here automatically.</div>;

  const changed = (i: number, get: (s: EvaluationSession) => string | undefined) => i > 0 && get(sessions[i]) !== get(sessions[i - 1]);

  return (
    <div className="page history">
      <section className="card">
        <h3>Evaluation history</h3>
        <p className="small muted">
          Each column is a recorded round. Bars show the share of samples where A (blue) or B (orange) was better; a dot marks a definition that changed since the
          previous round. Click a cell to inspect the prompt or criterion as it was.
        </p>
        <div className="table-wrap">
          <table className="history-grid">
            <thead>
              <tr>
                <th />
                {sessions.map((s, i) => (
                  <th key={s.id}>
                    #{i + 1}
                    <div className="small muted">{new Date(s.createdAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(['A', 'B'] as const).map((pid) => (
                <tr key={pid}>
                  <td>
                    <span className={`pill pill-${pid}`}>{pid}</span> prompt
                  </td>
                  {sessions.map((s, i) => {
                    const t = s.promptTemplates.find((p) => p.id === pid);
                    const isSel = item?.sessionId === s.id && item.kind === 'prompt' && item.id === pid;
                    return (
                      <td key={s.id} className={isSel ? 'selected' : ''}>
                        <button className="hist-cell" onClick={() => setItem({ sessionId: s.id, kind: 'prompt', id: pid })} title={t?.text}>
                          {changed(i, (x) => x.promptTemplates.find((p) => p.id === pid)?.text) && <span className="dot" />}
                          {t?.name}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
              {criteriaRows.map((c) => (
                <tr key={c.id}>
                  <td>{c.name}</td>
                  {sessions.map((s, i) => {
                    const crit = s.criteria.find((x) => x.id === c.id);
                    const p = s.performance.find((x) => x.criterionId === c.id);
                    const isSel = item?.sessionId === s.id && item.kind === 'criterion' && item.id === c.id;
                    if (!crit) return <td key={s.id} className="muted small">—</td>;
                    const n = p ? p.A + p.B + p.tie || 1 : 1;
                    return (
                      <td key={s.id} className={isSel ? 'selected' : ''}>
                        <button className="hist-cell" onClick={() => setItem({ sessionId: s.id, kind: 'criterion', id: c.id })} title={crit.description}>
                          {changed(i, (x) => {
                            const cc = x.criteria.find((y) => y.id === c.id);
                            return cc && `${cc.name}|${cc.description}`;
                          }) && <span className="dot" />}
                          {p && (
                            <span className="mini-bar" aria-label={`A ${p.A}, tie ${p.tie}, B ${p.B}`}>
                              <i style={{ width: `${(p.A / n) * 100}%`, background: COLORS.A }} />
                              <i style={{ width: `${(p.tie / n) * 100}%`, background: COLORS.tie }} />
                              <i style={{ width: `${(p.B / n) * 100}%`, background: COLORS.B }} />
                            </span>
                          )}
                          <span className="small">
                            {p ? `${p.A}–${p.tie}–${p.B}` : ''}
                          </span>
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {def && item && (
        <section className="card">
          <div className="row-between">
            <h4>
              {item.kind === 'prompt' ? 'Prompt' : 'Criterion'} as of round #{sessions.findIndex((s) => s.id === item.sessionId) + 1}
            </h4>
            <button
              className="secondary small"
              onClick={() => {
                if (item.kind === 'prompt') {
                  const t = def as PromptTemplate;
                  update({ promptTemplates: editable.promptTemplates.map((p) => (p.id === t.id ? { ...t } : p)) });
                } else {
                  const c = def as Criterion;
                  const exists = editable.criteria.some((x) => x.id === c.id);
                  update({ criteria: exists ? editable.criteria.map((x) => (x.id === c.id ? { ...c } : x)) : [...editable.criteria, { ...c }] });
                }
              }}
            >
              Restore into workspace
            </button>
          </div>
          {'text' in def ? (
            <>
              <b>{def.name}</b>
              <pre className="prompt-pre">{def.text}</pre>
            </>
          ) : (
            <>
              <b>{def.name}</b>
              <p>{def.description}</p>
            </>
          )}
        </section>
      )}
    </div>
  );
}
