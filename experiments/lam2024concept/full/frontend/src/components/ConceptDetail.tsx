import { useState } from "react";
import type { ConceptDetailData, ConceptSpec } from "../types";
import { ConceptForm } from "./ConceptForm";

interface Props {
  data: ConceptDetailData;
  busy: boolean;
  onEdit: (s: ConceptSpec) => void;
  onDelete: () => void;
  onClose: () => void;
}

function Highlight({ text, quote }: { text: string; quote: string }) {
  const q = quote.trim();
  const i = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1;
  if (i < 0) return <>{text}</>;
  return <>{text.slice(0, i)}<mark>{text.slice(i, i + q.length)}</mark>{text.slice(i + q.length)}</>;
}

/** Process 6: concept_detail_view (provenance + matching texts); entry point of process 9 (edit + rescore). */
export function ConceptDetail({ data, busy, onEdit, onDelete, onClose }: Props) {
  const [editing, setEditing] = useState(false);
  const [filter, setFilter] = useState<"match" | "all">("match");
  const c = data.concept;
  const maxH = Math.max(1, ...data.prevalence.histogram.map((h) => h.count));
  const rows = data.matching_examples.filter((e) => filter === "all" || e.match);

  return (
    <div className="panel detail">
      <div className="detail-head">
        <h2>{c.name}</h2>
        <button className="link" onClick={onClose}>✕</button>
      </div>
      <p className="criteria">{c.criteria}</p>
      <p className="muted small">origin: {c.origin}{c.round ? ` · round ${c.round}` : ""} · {data.prevalence.n_matches} of {data.prevalence.n_scored} texts match</p>

      {editing ? (
        <ConceptForm title="Edit concept" initial={{ name: c.name, criteria: c.criteria }} submitLabel="Save & rescore" busy={busy}
          onSubmit={(s) => { onEdit(s); setEditing(false); }} onCancel={() => setEditing(false)} />
      ) : (
        <div className="row">
          <button disabled={busy} onClick={() => setEditing(true)}>Edit &amp; rescore</button>
          <button disabled={busy} className="danger" onClick={() => confirm(`Delete “${c.name}”?`) && onDelete()}>Delete</button>
        </div>
      )}

      {data.provenance.history.length > 0 && (
        <details>
          <summary>Earlier versions ({data.provenance.history.length})</summary>
          <ul className="history">
            {data.provenance.history.map((h, i) => (
              <li key={i}><b>{h.name}</b> — {h.criteria} <span className="muted">({h.n_matches} matches)</span></li>
            ))}
          </ul>
        </details>
      )}

      <h3>Score distribution</h3>
      <div className="hist">
        {data.prevalence.histogram.map((h) => (
          <div key={h.score} className="hist-col">
            <div className="hist-bar" style={{ height: `${(h.count / maxH) * 60}px` }} title={`${h.count} texts`} />
            <span className="small">{h.score}</span>
            <span className="small muted">{h.count}</span>
          </div>
        ))}
      </div>
      <h3>Prevalence by slice</h3>
      <table className="mini">
        <tbody>
          {data.prevalence.by_slice.map((s) => (
            <tr key={s.slice_id}><td>{s.name}</td><td className="mono">{s.count}/{s.size}</td>
              <td><div className="bar" style={{ width: `${s.size ? (s.count / s.size) * 100 : 0}%` }} /></td></tr>
          ))}
        </tbody>
      </table>

      {data.provenance.examples.length > 0 && (
        <>
          <h3>Representative examples</h3>
          <ul className="quotes">{data.provenance.examples.map((e, i) => <li key={i}>“{e}”</li>)}</ul>
        </>
      )}
      {data.provenance.subconcepts.length > 0 && (
        <details>
          <summary>Contributing subconcepts ({data.provenance.subconcepts.length} bullets)</summary>
          <ul className="subconcepts">
            {data.provenance.subconcepts.map((s, i) => (
              <li key={i}>
                <b>{s.text}</b> <span className="muted small">(text {s.doc_id})</span>
                {s.quotes.length > 0 && <ul className="quotes">{s.quotes.map((q, k) => <li key={k}>“{q}”</li>)}</ul>}
              </li>
            ))}
          </ul>
        </details>
      )}

      <h3>
        Texts with scores{" "}
        <select value={filter} onChange={(e) => setFilter(e.target.value as "match" | "all")}>
          <option value="match">matching only</option><option value="all">all</option>
        </select>
      </h3>
      <ul className="examples">
        {rows.map((e) => (
          <li key={e.doc_id} className={e.match ? "match" : ""}>
            <div className="ex-head"><span className="score">{e.score.toFixed(2)}</span><span className="muted small">#{e.doc_id}</span></div>
            <div className="ex-text"><Highlight text={e.text} quote={e.quote} /></div>
            {e.rationale && <div className="rationale">{e.rationale}</div>}
          </li>
        ))}
        {rows.length === 0 && <li className="muted">No matching texts at this threshold.</li>}
      </ul>
    </div>
  );
}
