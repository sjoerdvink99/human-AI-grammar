// P3: (r8_1 + r2 + r3 + r4) -> [tool extract] r9 -> [human select] r10
//     -> [model_1 generate]~ r11 + r12 -> [human select] r13 -> [tool compose] r8_2
import { useEffect, useMemo, useState } from "react";
import * as api from "../api";
import { addChildRule, extractPath, findRule } from "../rubric";
import type { Example, Labeling, Refinement, Rubric } from "../types";
import { ErrorNote, LabelBadge, LabelChoice, RuleTree, Spinner } from "./common";

export function Refiner({
  example,
  labeling,
  rubric,
  labels,
  onCompose,
  onHighlight,
}: {
  example: Example;
  labeling: Labeling | null;
  rubric: Rubric;
  labels: string[];
  onCompose: (r: Rubric) => void;
  onHighlight: (ids: string[]) => void;
}) {
  const path = useMemo(() => (labeling ? extractPath(rubric, example, labeling) : []), [rubric, example, labeling]); // r9
  const [selectedId, setSelectedId] = useState<string | null>(null); // r10
  const [proposal, setProposal] = useState<Refinement | null>(null); // r11 + r12
  const [chosen, setChosen] = useState<string | null>(null); // r13
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<string | null>(null);

  useEffect(() => {
    onHighlight(selectedId ? [selectedId] : []);
  }, [selectedId, onHighlight]);
  useEffect(() => () => onHighlight([]), [onHighlight]);

  const ready = rubric.rules.length > 0 && !!labeling;
  const selected = selectedId ? findRule(rubric.rules, selectedId) ?? null : null;

  const generate = async () => {
    if (!selected) return;
    setBusy(true);
    setError(null);
    try {
      const out = await api.refineRule({ example, rubric: rubric.rules, path, selected, labels });
      setProposal(out);
      setChosen(out.label);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const compose = () => {
    if (!proposal || !chosen || !selected) return;
    onCompose(addChildRule(rubric, selected.id, proposal.criterion, chosen));
    setAdded(`Added refinement under ${selected.id}: "${proposal.criterion}" → ${chosen}`);
    setProposal(null);
    setChosen(null);
  };

  return (
    <section className={`card ${ready ? "" : "disabled-card"}`}>
      <div className="panel-head">
        <h3>Refine the rubric with this example</h3>
        <span className="muted small">step 3</span>
      </div>
      {!ready ? (
        <p className="muted small">
          {rubric.rules.length === 0 ? "Add at least one rule to the rubric first." : "Ask the labeler about this example first."}
        </p>
      ) : (
        <>
          <p className="muted small">
            Rules that bear on this example (same label as the labeler's, reported as applying, or sharing key words). Pick
            the rule to refine.
          </p>
          <RuleTree
            rules={path}
            labels={labels}
            selectedId={selectedId}
            onSelect={(r) => {
              setSelectedId(r.id);
              setProposal(null);
              setAdded(null);
            }}
          />
          {path.length === 0 && <p className="small muted">No rule in the rubric relates to this example — write a new rule above.</p>}
          <div className="row gap">
            <button className="btn" disabled={!selected || busy} onClick={generate}>
              {proposal ? "Propose another refinement" : "Propose refinement"}
            </button>
            {busy && <Spinner text="Drafting a refinement…" />}
          </div>
          <ErrorNote error={error} />
          {proposal && selected && (
            <div className={`proposal ${busy ? "stale" : ""}`}>
              <div className="small muted">Under {selected.id}:</div>
              <div className="node">
                IF {proposal.criterion} <span className="arrow">→</span>{" "}
                <LabelBadge label={proposal.label} labels={labels} />
              </div>
              <div className="small muted">{proposal.explanation}</div>
              <div className="small">Label for this refinement:</div>
              <LabelChoice labels={labels} value={chosen} suggested={proposal.label} onChange={setChosen} />
              <button className="btn primary" disabled={!chosen} onClick={compose}>
                Add refinement to rubric
              </button>
            </div>
          )}
          {added && <div className="ok small">✓ {added}</div>}
        </>
      )}
    </section>
  );
}
