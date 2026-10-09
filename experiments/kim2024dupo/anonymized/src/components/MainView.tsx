// r7 (query / main chart specification, versioned) and r24 (its rendering by tool_5).
import { current, useApp } from '../store';
import { isComplete } from '../tools/tool1_spec';
import { chartToVl, typedEncodings } from '../tools/tool4_vegalite';
import { VegaChart } from '../tools/tool5_render';
import type { Mark } from '../types';

export function MainView() {
  const { r7_query, r3_schema, revertQuery } = useApp();
  if (!r3_schema || !r7_query.length) return null;
  const cur = current(r7_query)!;
  const q = cur.value;
  const complete = isComplete(q);
  return (
    <section className="panel main-view">
      <h2>
        Main chart <span className="rid">r7_{cur.version} → r24</span>
      </h2>
      <div className="shelves">
        <div className="shelf">
          <span className="shelf-ch">mark</span>
          <span className={q.mark === '?' ? 'wild' : ''}>{q.mark}</span>
        </div>
        {q.encodings.map((e, i) => (
          <div key={i} className="shelf">
            <span className="shelf-ch">{e.channel === '?' ? '?' : e.channel}</span>
            <span className={e.field === '?' ? 'wild' : ''}>{e.field === '*' ? 'count(*)' : e.field}</span>
            {e.aggregate !== 'none' && e.field !== '*' && <span className={`tag ${e.aggregate === '?' ? 'wild' : ''}`}>agg {e.aggregate}</span>}
            {e.bin !== false && <span className={`tag ${e.bin === '?' ? 'wild' : ''}`}>bin {String(e.bin)}</span>}
            {e.optional && <span className="tag muted">optional</span>}
          </div>
        ))}
      </div>
      {complete ? (
        <VegaChart spec={chartToVl(q.mark as Mark, typedEncodings(q.encodings, r3_schema))} rows={r3_schema.rows} width={420} height={260} />
      ) : (
        <div className="placeholder">
          r7_{cur.version} is a partial query (<span className="wild">?</span> = left open for the recommender). Choose “Use as main” on a recommendation to
          specify it.
        </div>
      )}
      <details>
        <summary>Versions of r7 ({r7_query.length})</summary>
        <div className="versions">
          {r7_query.map((v) => (
            <div key={v.version} className={`version ${v.version === cur.version ? 'cur' : ''}`}>
              <span>r7_{v.version}</span>
              <span className="muted tiny">{v.note}</span>
              {v.version !== cur.version && (
                <button className="link" onClick={() => revertQuery(v.version)}>
                  restore
                </button>
              )}
            </div>
          ))}
        </div>
      </details>
    </section>
  );
}
