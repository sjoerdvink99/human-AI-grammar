// r13* → r14* (recommendations) and r21* → r22* (related charts), rendered by tool_5.
// Human selections on cards: r15 (process 3), r23 (process 4), r25 (process 5), r34 (process 8).
import { useApp } from '../store';
import type { ExecutedChart, Row } from '../types';
import { VegaChart } from '../tools/tool5_render';

function describe(c: ExecutedChart) {
  return c.solution.encodings
    .map((e) => `${e.channel}: ${e.field === '*' ? 'count' : `${e.aggregate !== 'none' ? e.aggregate + ' ' : ''}${e.bin ? 'binned ' : ''}${e.field}`}`)
    .join(' · ');
}

function Card({ c, rows, children, highlight }: { c: ExecutedChart; rows: Row[]; children?: React.ReactNode; highlight?: string }) {
  const viol = Object.entries(c.violations).filter(([, n]) => n);
  return (
    <div className={`card ${highlight ?? ''}`}>
      <div className="row between">
        <span className="cid">
          {c.id} · {c.solution.mark}
        </span>
        <span className="cost" title="cost (r12/r20): lower is better">
          cost {c.cost}
        </span>
      </div>
      <VegaChart spec={c.spec} rows={rows} width={200} height={130} />
      <div className="tiny muted desc">{describe(c)}</div>
      {viol.length > 0 && (
        <div className="viol">
          {viol.map(([k, n]) => (
            <span key={k} className="vchip">
              {k}
              {n! > 1 ? `×${n}` : ''}
            </span>
          ))}
        </div>
      )}
      <div className="card-actions">{children}</div>
    </div>
  );
}

export function Recommendations() {
  const { recommend, r3_schema, r34_pair, p3_exploreRelated, p4_specify, p8_mark, p8_learn, r15_anchor } = useApp();
  if (!recommend || !r3_schema) return null;
  return (
    <section className="panel">
      <h2>
        Recommendations <span className="rid">r13* → r14*</span>
        <span className="muted tiny">
          {' '}
          {recommend.solutions.length} answer sets · {recommend.selected.length} shown · {recommend.ms.toFixed(0)} ms
        </span>
      </h2>
      <div className="pref-bar">
        <span className="small">
          Teach preferences (process 8): mark one chart <b>better</b> and one <b>worse</b>, then learn.
        </span>
        <span className="small">
          better: <b>{r34_pair.better ?? '—'}</b> · worse: <b>{r34_pair.worse ?? '—'}</b>
        </span>
        <button className="primary small-btn" disabled={!r34_pair.better || !r34_pair.worse} onClick={p8_learn}>
          Learn weights
        </button>
      </div>
      {recommend.errors.length > 0 && <div className="error small">{recommend.errors.join('; ')}</div>}
      <div className="gallery">
        {recommend.selected.map((c) => (
          <Card
            key={c.id}
            c={c}
            rows={r3_schema.rows}
            highlight={r34_pair.better === c.id ? 'better' : r34_pair.worse === c.id ? 'worse' : r15_anchor?.id === c.id ? 'anchor' : ''}
          >
            <button onClick={() => p4_specify(c)} title="Process 4: make this the main chart (r23)">
              Use as main
            </button>
            <button onClick={() => p3_exploreRelated(c)} title="Process 3: explore charts near this one (r15)">
              Related
            </button>
            <button className={`icon ${r34_pair.better === c.id ? 'on' : ''}`} onClick={() => p8_mark('better', c.id)} title="Prefer this chart">
              ▲
            </button>
            <button className={`icon ${r34_pair.worse === c.id ? 'on' : ''}`} onClick={() => p8_mark('worse', c.id)} title="Prefer this chart less">
              ▼
            </button>
          </Card>
        ))}
      </div>
    </section>
  );
}

export function Related() {
  const { related, r15_anchor, r3_schema, r7_query, p5_compose, r25_related } = useApp();
  if (!related || !r15_anchor || !r3_schema) return null;
  return (
    <section className="panel">
      <h2>
        Related to {r15_anchor.id} <span className="rid">r15 → r21* → r22*</span>
        <span className="muted tiny"> {related.ms.toFixed(0)} ms</span>
      </h2>
      <div className="muted small">Charts at most two edits away from the anchor, ranked by the same weights plus an edit penalty.</div>
      <div className="gallery">
        {related.selected.map((c) => (
          <Card key={c.id} c={c} rows={r3_schema.rows} highlight={r25_related?.id === c.id ? 'anchor' : ''}>
            <button onClick={() => p5_compose(c)} disabled={!r7_query.length} title="Process 5: compose with the main chart (r25)">
              Compose with main
            </button>
          </Card>
        ))}
      </div>
    </section>
  );
}
