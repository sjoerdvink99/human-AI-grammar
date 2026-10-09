// P1: r2 example + [model_1 generate]~ -> r3 rationale + r4 label.
// Hosts P2 (RuleBuilder) and P3 (Refiner) for the same example.
import { useState } from "react";
import * as api from "../api";
import { goldExamples } from "../tools";
import type { Dataset, Example, Labeling, Rubric } from "../types";
import { ErrorNote, LabelBadge, Spinner } from "./common";
import { RuleBuilder } from "./RuleBuilder";
import { Refiner } from "./Refiner";

export function ExamplePanel({
  dataset,
  example,
  gold,
  labeling,
  onLabeling,
  rubric,
  onRubric,
  onHighlight,
}: {
  dataset: Dataset;
  example: Example | null;
  gold?: string;
  labeling: Labeling | null;
  onLabeling: (l: Labeling) => void;
  rubric: Rubric;
  onRubric: (r: Rubric) => void;
  onHighlight: (ids: string[]) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!example)
    return (
      <div className="empty">
        <p>Select a row in the dataset to start.</p>
        <p className="muted">
          The labeler will explain how it would label the item. From there you can write a rule for the rubric, or refine an
          existing rule.
        </p>
      </div>
    );

  const generate = async () => {
    setBusy(true);
    setError(null);
    try {
      // Built only from r1 (label set + confirmed rows) and r2 — no rubric in this step.
      onLabeling(
        await api.labelExample({
          example,
          labels: dataset.labels,
          goldExamples: goldExamples(dataset, [example.id]),
        }),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const otherFields = Object.entries(example.fields).filter(([k]) => k !== dataset.textColumn);

  return (
    <div className="example">
      <section className="card">
        <div className="panel-head">
          <h3>Example {example.id.replace("row", "#")}</h3>
          {gold && (
            <span className="small">
              confirmed: <LabelBadge label={gold} labels={dataset.labels} />
            </span>
          )}
        </div>
        <blockquote className="example-text">{example.text}</blockquote>
        {otherFields.length > 0 && (
          <dl className="fields">
            {otherFields.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        )}
        <div className="labeler">
          <div className="row gap">
            <button className="btn primary" onClick={generate} disabled={busy}>
              {labeling ? "Ask labeler again" : "Ask labeler"}
            </button>
            {busy && <Spinner text="Labeler is reading the example…" />}
          </div>
          <ErrorNote error={error} />
          {labeling && (
            <div className={`model-out ${busy ? "stale" : ""}`}>
              <div>
                Labeler says <LabelBadge label={labeling.label} labels={dataset.labels} />
                {gold && gold !== labeling.label && <span className="warn"> disagrees with confirmed label</span>}
              </div>
              <p className="rationale">{labeling.rationale}</p>
            </div>
          )}
        </div>
      </section>

      <RuleBuilder
        key={`rb-${example.id}`}
        example={example}
        labels={dataset.labels}
        onCompose={(next) => onRubric(next)}
        rubric={rubric}
      />

      <Refiner
        key={`rf-${example.id}-${labeling?.rationale ?? ""}`}
        example={example}
        labeling={labeling}
        rubric={rubric}
        labels={dataset.labels}
        onCompose={onRubric}
        onHighlight={onHighlight}
      />
    </div>
  );
}
