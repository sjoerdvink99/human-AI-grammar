import { label, normalize } from "../prevalence";
import type { AppState, Normalization } from "../types";

interface Props {
  state: AppState;
  normalization: Normalization;
  onNormalization: (n: Normalization) => void;
  selectedConcept: string | null;
  selectedSlice: string | null;
  onSelectConcept: (id: string) => void;
  onSelectSlice: (id: string) => void;
  checked: string[];
  onCheck: (ids: string[]) => void;
  onAddSlice: () => void;
  onAddConcept: () => void;
  onMerge: () => void;
  onSplit: () => void;
  busy: boolean;
}

const ROW_H = 34;
const COL_W = 92;
const LABEL_W = 250;
const HEAD_H = 64;
const MAX_R = 14;

/** Processes 3–5: the concept × slice prevalence matrix (matrix_view / normalized_matrix_view). */
export function MatrixView(p: Props) {
  const { state, normalization } = p;
  const concepts = state.concepts;
  const slices = state.slices;
  if (!concepts.length) {
    return <div className="panel matrix empty"><p className="muted">No concepts yet. Load a dataset and run concept induction.</p></div>;
  }
  const values = normalize(state.prevalence, concepts.map((c) => c.id), slices.map((s) => s.id), normalization);
  const width = LABEL_W + slices.length * COL_W + 20;
  const height = HEAD_H + concepts.length * ROW_H + 10;
  const toggle = (id: string) => p.onCheck(p.checked.includes(id) ? p.checked.filter((x) => x !== id) : [...p.checked, id]);

  return (
    <div className="panel matrix">
      <div className="toolbar">
        <span>Normalize:</span>
        {(["none", "concept", "slice"] as Normalization[]).map((n) => (
          <button key={n} className={normalization === n ? "on" : ""} onClick={() => p.onNormalization(n)}>
            {n === "none" ? "Counts" : n === "concept" ? "By concept" : "By slice"}
          </button>
        ))}
        <span className="spacer" />
        <button onClick={p.onAddSlice}>+ Slice</button>
        <button onClick={p.onAddConcept} disabled={p.busy}>+ Concept</button>
        <button onClick={p.onMerge} disabled={p.busy || p.checked.length < 2} title="Select ≥2 concepts">Merge ({p.checked.length})</button>
        <button onClick={p.onSplit} disabled={p.busy || p.checked.length !== 1} title="Select exactly 1 concept">Split</button>
      </div>
      <div className="matrix-scroll">
        <svg width={width} height={height} role="grid">
          {slices.map((s, j) => {
            const x = LABEL_W + j * COL_W + COL_W / 2;
            const sel = p.selectedSlice === s.id;
            return (
              <g key={s.id} className="col-head" onClick={() => p.onSelectSlice(s.id)} style={{ cursor: "pointer" }}>
                <rect x={x - COL_W / 2 + 2} y={4} width={COL_W - 4} height={HEAD_H - 10} rx={6} className={sel ? "hl" : "hover-bg"} />
                <text x={x} y={26} textAnchor="middle" className="col-label">{s.name.length > 12 ? s.name.slice(0, 11) + "…" : s.name}</text>
                <text x={x} y={44} textAnchor="middle" className="muted-svg">n={state.prevalence.slice_sizes[s.id] ?? 0}</text>
                <title>{s.name}</title>
              </g>
            );
          })}
          {concepts.map((c, i) => {
            const y = HEAD_H + i * ROW_H + ROW_H / 2;
            const sel = p.selectedConcept === c.id;
            return (
              <g key={c.id}>
                <rect x={0} y={y - ROW_H / 2} width={width} height={ROW_H} className={sel ? "row-hl" : i % 2 ? "row-odd" : "row-even"} />
                <foreignObject x={4} y={y - 10} width={20} height={20}>
                  <input type="checkbox" checked={p.checked.includes(c.id)} onChange={() => toggle(c.id)} aria-label={`select ${c.name}`} />
                </foreignObject>
                <g onClick={() => p.onSelectConcept(c.id)} style={{ cursor: "pointer" }}>
                  <text x={28} y={y + 4} className="row-label">{c.name.length > 30 ? c.name.slice(0, 29) + "…" : c.name}</text>
                  <title>{c.name}: {c.criteria}</title>
                </g>
                {c.origin !== "induced" && <text x={LABEL_W - 8} y={y + 4} textAnchor="end" className="badge-svg">{c.origin}</text>}
                {slices.map((s, j) => {
                  const v = values[c.id][s.id];
                  const cx = LABEL_W + j * COL_W + COL_W / 2;
                  return (
                    <g key={s.id} onClick={() => p.onSelectConcept(c.id)} style={{ cursor: "pointer" }}>
                      <circle cx={cx - 14} cy={y} r={Math.max(v > 0 ? 2 : 0, Math.sqrt(v) * MAX_R)} className="dot" />
                      <text x={cx + 6} y={y + 4} className="cell-label">{label(state.prevalence, c.id, s.id, normalization, v)}</text>
                    </g>
                  );
                })}
              </g>
            );
          })}
        </svg>
      </div>
      <p className="muted small">
        Circle area ∝ {normalization === "none" ? "matching texts" : normalization === "concept" ? "share of the concept's matches in the slice" : "share of the slice's texts that match"}.
        Click a concept name for details and provenance; click a slice header for its texts.
      </p>
    </div>
  );
}
