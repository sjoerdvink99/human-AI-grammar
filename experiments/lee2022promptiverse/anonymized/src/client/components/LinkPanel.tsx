// Process 3: link a map concept to another concept with a model-suggested relation label.
import { useEffect, useMemo, useState } from "react";
import { RELATIONS, type ConceptGraph, type LinkCandidate, type Relation } from "../../shared/types";
import { matchLinkTargets } from "../../shared/tool1";
import { realizeProposition } from "../../shared/tool2";
import { assign } from "../api";

interface Props {
  r1: string;
  r3: ConceptGraph;
  r5: ConceptGraph;
  r8: string | null;
  r10: LinkCandidate | null;
  setR10: (c: LinkCandidate | null) => void;
  onCommit: (r10: LinkCandidate, r12: Relation, r13: string) => void;
  onCandidates: (c: LinkCandidate[]) => void;
}

export function LinkPanel({ r1, r3, r5, r8, r10, setR10, onCommit, onCandidates }: Props) {
  // [tool_1 match] r1 + r3 + r5 + r8 -> r9*
  const r9 = useMemo(() => (r8 ? matchLinkTargets(r1, r3, r5, r8) : []), [r1, r3, r5, r8]);
  useEffect(() => onCandidates(r9), [r9]);

  const [r11, setR11] = useState<Relation[] | null>(null);
  const [rationale, setRationale] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [r12, setR12] = useState<Relation | null>(null);
  const [r13, setR13] = useState("");
  const [showAll, setShowAll] = useState(false);

  // [model_2 assign] r1 + r3 + r10 -> r11*, triggered when the human picks a candidate
  const runAssign = async (c: LinkCandidate) => {
    setR11(null);
    setR12(null);
    setR13("");
    setError("");
    setLoading(true);
    try {
      const res = await assign({ r1, source: c.sourceLabel, target: c.targetLabel, referenceRelation: c.referenceRelation });
      setR11(res.labels);
      setRationale(res.rationale);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (r10) runAssign(r10);
    else (setR11(null), setR12(null), setR13(""));
  }, [r10?.sourceId, r10?.targetLabel]);

  // [human assign] -> r12 ; [tool_2 generate] r10 + r12 -> r13
  const chooseLabel = (rel: Relation) => {
    setR12(rel);
    if (r10) setR13(realizeProposition(r10.sourceLabel, rel, r10.targetLabel));
  };

  if (!r8) return <p className="hint">Click a concept in your map to start a link.</p>;
  const src = r5.nodes.find((n) => n.id === r8);
  const shown = showAll ? r9 : r9.slice(0, 8);

  return (
    <div className="link-panel">
      <h3>
        Link from <span className="chip sel">{src?.label}</span>
      </h3>
      {!r10 && (
        <>
          <p className="hint">Candidate targets (from the reference graph and sentences mentioning both):</p>
          {r9.length === 0 && <p className="hint">No candidates found.</p>}
          <ul className="cands">
            {shown.map((c) => (
              <li key={c.targetLabel}>
                <button onClick={() => setR10(c)}>
                  <span className="cand-label">{c.targetLabel}</span>
                  <span className="meta">
                    {c.referenceRelation && <span className="tag">ref: {c.referenceRelation}</span>}
                    {c.cooccurrences > 0 && <span className="tag">{c.cooccurrences}× together</span>}
                    {!c.inMap && <span className="tag new">new</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {r9.length > 8 && (
            <button className="link" onClick={() => setShowAll(!showAll)}>
              {showAll ? "Show fewer" : `Show all ${r9.length}`}
            </button>
          )}
        </>
      )}
      {r10 && (
        <div className="assign">
          <div className="pair">
            <span className="chip">{r10.sourceLabel}</span> → <span className="chip">{r10.targetLabel}</span>
            <button className="link" onClick={() => setR10(null)}>change</button>
          </div>
          {loading && <p className="loading">Asking the model for relation labels…</p>}
          {error && (
            <p className="error">
              {error} <button className="link" onClick={() => runAssign(r10)}>retry</button>
            </p>
          )}
          {r11 && (
            <>
              <p className="hint">Suggested labels{rationale ? ` — ${rationale}` : ""}</p>
              <div className="chips">
                {r11.map((l) => (
                  <button key={l} className={`chip btn ${r12 === l ? "sel" : ""}`} onClick={() => chooseLabel(l)}>
                    {l}
                  </button>
                ))}
                <button className="link" onClick={() => runAssign(r10)}>regenerate</button>
              </div>
              <label className="other">
                or another label:{" "}
                <select value={r12 && !r11.includes(r12) ? r12 : ""} onChange={(e) => e.target.value && chooseLabel(e.target.value as Relation)}>
                  <option value="">—</option>
                  {RELATIONS.filter((r) => !r11.includes(r)).map((r) => (
                    <option key={r}>{r}</option>
                  ))}
                </select>
              </label>
            </>
          )}
          {r12 && (
            <div className="proposition">
              <p className="hint">Proposition</p>
              <p className="prop-text">{r13}</p>
              <button className="primary" onClick={() => onCommit(r10, r12, r13)}>Add link to map</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
