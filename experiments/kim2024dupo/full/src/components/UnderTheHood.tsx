// Formal artifacts: exploration_search / alteration_search programs, solver answer sets, translated rules.
import { useState } from 'react';
import { useStore } from '../state/store';
import { AspCode, FormalRule } from './FormalRule';

export function UnderTheHood() {
  const traces = useStore((s) => s.traces);
  const [open, setOpen] = useState(false);
  const [idx, setIdx] = useState(0);
  const t = traces[idx];
  return (
    <div className={`drawer ${open ? 'open' : ''}`}>
      <button className="drawer-toggle" onClick={() => setOpen(!open)}>
        {open ? '▾' : '▴'} Under the hood {traces.length > 0 && <span className="muted">({traces.length} searches)</span>}
      </button>
      {open && (
        <div className="drawer-body">
          {!t && <p className="muted">No searches yet.</p>}
          {t && (
            <>
              <div className="row">
                <select value={idx} onChange={(e) => setIdx(Number(e.target.value))}>
                  {traces.map((tr, i) => (
                    <option key={i} value={i}>
                      {tr.kind} · {new Date(tr.at).toLocaleTimeString()} · {tr.answerSets.length} answer sets
                    </option>
                  ))}
                </select>
                <span className="muted">solver time {(t.solveTime * 1000).toFixed(0)} ms</span>
              </div>
              <div className="drawer-cols">
                <div>
                  <h4>Logic program</h4>
                  <AspCode program={t.program} />
                </div>
                <div>
                  <h4>Answer sets → rules</h4>
                  <ol className="answer-sets">
                    {t.answerSets.slice(0, 60).map((as, i) => (
                      <li key={i}>
                        <code>{as.join(' ')}</code>
                        {t.rules[i].map((r, j) => (
                          <div key={j} className="indent">
                            <FormalRule rule={r} />
                          </div>
                        ))}
                      </li>
                    ))}
                  </ol>
                  {t.answerSets.length > 60 && <p className="muted">…{t.answerSets.length - 60} more</p>}
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
