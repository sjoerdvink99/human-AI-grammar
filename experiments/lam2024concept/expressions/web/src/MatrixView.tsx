// P3 tool_3 translate: prevalence -> matrix_view. P5: normalization toggle. P6/P7: selecting rows/columns.
import type { Concept, PrevalenceCell, Slice } from './api.ts';

export type Normalization = 'count' | 'slice' | 'concept';

/** P5 tool_3 modify: prevalence -> normalized_prevalence. */
export function normalize(cells: PrevalenceCell[], mode: Normalization): Map<string, number> {
  const out = new Map<string, number>();
  for (const c of cells) {
    const v = mode === 'count' ? c.count : mode === 'slice' ? (c.sliceSize ? c.count / c.sliceSize : 0) : c.conceptTotal ? c.count / c.conceptTotal : 0;
    out.set(`${c.conceptId}|${c.sliceId}`, v);
  }
  return out;
}

const fmt = (v: number, mode: Normalization) => (mode === 'count' ? String(v) : `${Math.round(v * 100)}%`);

export function MatrixView(props: {
  concepts: Concept[];
  slices: Slice[];
  prevalence: PrevalenceCell[];
  normalization: Normalization;
  selectedConcept?: string;
  selectedSlice?: string;
  onSelectConcept: (id: string) => void;
  onSelectSlice: (id: string) => void;
  onRemoveSlice: (id: string) => void;
}) {
  const { concepts, slices, prevalence, normalization } = props;
  const values = normalize(prevalence, normalization);
  const max = Math.max(1e-9, ...values.values());
  const sizeOf = new Map(prevalence.map((c) => [c.sliceId, c.sliceSize]));

  if (!concepts.length) return <p className="muted">No concepts yet. Load a dataset and induce concepts.</p>;

  return (
    <div className="matrix-wrap">
      <table className="matrix">
        <thead>
          <tr>
            <th className="corner">Concept \ Slice</th>
            {slices.map((s) => (
              <th key={s.id} className={`slice-head ${props.selectedSlice === s.id ? 'sel' : ''}`} title={s.description}>
                <button className="link" onClick={() => props.onSelectSlice(s.id)}>{s.label}</button>
                <span className="muted small">n={sizeOf.get(s.id) ?? 0}</span>
                {s.custom && <button className="x" title="Remove slice" onClick={() => props.onRemoveSlice(s.id)}>×</button>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {concepts.map((c) => (
            <tr key={c.id} className={props.selectedConcept === c.id ? 'sel' : ''}>
              <th className="concept-head" title={c.prompt}>
                <button className="link" onClick={() => props.onSelectConcept(c.id)}>{c.name}</button>
                {c.source !== 'induced' && <span className="tag">{c.source}</span>}
              </th>
              {slices.map((s) => {
                const v = values.get(`${c.id}|${s.id}`) ?? 0;
                const r = v > 0 ? 3 + 15 * Math.sqrt(v / max) : 0;
                return (
                  <td key={s.id} onClick={() => props.onSelectConcept(c.id)} title={`${c.name} × ${s.label}: ${fmt(v, normalization)}`}>
                    <svg width="40" height="40" aria-hidden>
                      <circle cx="20" cy="20" r={r} className="dot" style={{ opacity: 0.35 + 0.65 * (v / max) }} />
                    </svg>
                    <span className="cell-val">{fmt(v, normalization)}</span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
