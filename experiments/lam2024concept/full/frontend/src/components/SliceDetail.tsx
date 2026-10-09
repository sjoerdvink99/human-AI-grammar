import type { AppState, SliceDetailData } from "../types";

interface Props { data: SliceDetailData; state: AppState; onDelete: () => void; onClose: () => void }

const OP_LABEL: Record<string, string> = { equals: "=", not_equals: "≠", contains: "contains", gt: ">", lt: "<", matches: "matches", not_matches: "does not match" };

/** Process 7: slice_detail_view. */
export function SliceDetail({ data, state, onDelete, onClose }: Props) {
  const name = (field: string) => field.startsWith("concept:")
    ? state.concepts.find((c) => `concept:${c.id}` === field)?.name ?? field : field;
  const max = Math.max(1, ...data.prevalence.map((p) => p.count));
  const thr = state.settings.score_threshold;
  return (
    <div className="panel detail">
      <div className="detail-head">
        <h2>{data.slice.name}</h2>
        <button className="link" onClick={onClose}>✕</button>
      </div>
      <p className="muted small">{data.size} texts</p>
      <h3>Criteria</h3>
      {data.slice.filters.length === 0 ? <p className="muted">All texts</p> : (
        <ul>{data.slice.filters.map((f, i) => <li key={i}><b>{name(f.field)}</b> {OP_LABEL[f.op]} {f.value && <code>{f.value}</code>}</li>)}</ul>
      )}
      {data.slice.id !== "s_all" && <button className="danger" onClick={onDelete}>Remove slice</button>}
      <h3>Concept prevalence</h3>
      <table className="mini">
        <tbody>
          {data.prevalence.map((p) => (
            <tr key={p.concept_id}><td>{p.name}</td><td className="mono">{p.count}</td>
              <td><div className="bar" style={{ width: `${(p.count / max) * 100}%` }} /></td></tr>
          ))}
        </tbody>
      </table>
      <h3>Texts</h3>
      <ul className="examples">
        {data.examples.map((e) => (
          <li key={e.doc_id}>
            <div className="ex-head"><span className="muted small">#{e.doc_id}</span>
              <span className="small muted">{Object.entries(e.meta).filter(([k]) => k !== state.settings.id_col).map(([k, v]) => `${k}: ${v}`).join(" · ")}</span></div>
            <div className="ex-text">{e.text}</div>
            <div className="chips">
              {state.concepts.filter((c) => (e.scores[c.id] ?? 0) > 0).map((c) => (
                <span key={c.id} className={(e.scores[c.id] ?? 0) >= thr ? "chip on" : "chip"} title={c.criteria}>
                  {c.name} {(e.scores[c.id] ?? 0).toFixed(2)}
                </span>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
