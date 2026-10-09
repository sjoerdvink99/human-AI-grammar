// P2: r2 -> [human specify] r5 -> [model_2 assign] r6 -> [human select] r7 -> [tool compose] r8_1
import { useState } from "react";
import * as api from "../api";
import { addRule } from "../rubric";
import type { Example, Rubric } from "../types";
import { ErrorNote, LabelChoice, Spinner } from "./common";

export function RuleBuilder({
  example,
  labels,
  rubric,
  onCompose,
}: {
  example: Example;
  labels: string[];
  rubric: Rubric;
  onCompose: (r: Rubric) => void;
}) {
  const [criterion, setCriterion] = useState(""); // r5
  const [assigned, setAssigned] = useState<{ label: string; reason: string; for: string } | null>(null); // r6
  const [chosen, setChosen] = useState<string | null>(null); // r7
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<string | null>(null);

  const stale = assigned && assigned.for !== criterion.trim();

  const assign = async () => {
    setBusy(true);
    setError(null);
    try {
      const out = await api.assignLabel({ example, criterion: criterion.trim(), labels });
      setAssigned({ ...out, for: criterion.trim() });
      setChosen(out.label);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const compose = () => {
    if (!chosen) return;
    onCompose(addRule(rubric, criterion, chosen));
    setAdded(`Added "${criterion.trim()}" → ${chosen}`);
    setCriterion("");
    setAssigned(null);
    setChosen(null);
  };

  return (
    <section className="card">
      <div className="panel-head">
        <h3>Write a rule from this example</h3>
        <span className="muted small">step 2</span>
      </div>
      <p className="muted small">Describe, in your own words, what about this item decides its label.</p>
      <textarea
        rows={2}
        value={criterion}
        placeholder="e.g. The message reports something that used to work and now fails"
        onChange={(e) => {
          setCriterion(e.target.value);
          setAdded(null);
        }}
      />
      <div className="row gap">
        <button className="btn" disabled={!criterion.trim() || busy} onClick={assign}>
          {assigned && !stale ? "Suggest label again" : "Suggest label"}
        </button>
        {busy && <Spinner text="Assigning a label…" />}
      </div>
      <ErrorNote error={error} />
      {assigned && !stale && (
        <div className="assign">
          <div className="small muted">Suggested: {assigned.reason}</div>
          <LabelChoice labels={labels} value={chosen} suggested={assigned.label} onChange={setChosen} />
          <button className="btn primary" disabled={!chosen} onClick={compose}>
            Add rule to rubric
          </button>
        </div>
      )}
      {stale && <div className="small muted">The rule text changed — ask for a label again.</div>}
      {added && <div className="ok small">✓ {added}</div>}
    </section>
  );
}
