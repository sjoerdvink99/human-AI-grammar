// P5: (r1 + r8_3) -> [tool select] r14* -> [model_1 generate]~ r15* + r16*
//     -> [human modify] -> back to (r1 + r8_3): confirmed labels are written into r1.
import { useState } from "react";
import * as api from "../api";
import { goldExamples, runPool, selectBatch } from "../tools";
import type { Dataset, Example, Labeling, Rubric } from "../types";
import { LabelBadge, LabelChoice, Spinner } from "./common";

export interface BatchItem {
  example: Example;
  labeling?: Labeling;
  error?: string;
  final?: string;
}
export interface BatchRound {
  round: number;
  rubricVersion: number;
  items: BatchItem[];
  committed: boolean;
}

export function BatchReview({
  dataset,
  rubric,
  rounds,
  setRounds,
  onCommit,
}: {
  dataset: Dataset;
  rubric: Rubric;
  rounds: BatchRound[];
  setRounds: (fn: (r: BatchRound[]) => BatchRound[]) => void;
  onCommit: (labels: Record<string, string>) => void;
}) {
  const [size, setSize] = useState(5);
  const [running, setRunning] = useState(false);
  const current = rounds.find((r) => !r.committed) ?? null;
  const past = rounds.filter((r) => r.committed);
  const remaining = dataset.rows.filter((r) => !r.gold).length;

  const patchItem = (roundNo: number, i: number, patch: Partial<BatchItem>) =>
    setRounds((rs) =>
      rs.map((r) => (r.round === roundNo ? { ...r, items: r.items.map((it, j) => (j === i ? { ...it, ...patch } : it)) } : r)),
    );

  const labelItems = async (roundNo: number, examples: Example[], indices: number[]) => {
    setRunning(true);
    const context = goldExamples(dataset, examples.map((e) => e.id));
    await runPool(
      indices,
      3,
      (i) => api.labelExample({ example: examples[i], labels: dataset.labels, rubric: rubric.rules, goldExamples: context }),
      (k, res) => {
        const i = indices[k];
        if (res instanceof Error) patchItem(roundNo, i, { error: res.message });
        else patchItem(roundNo, i, { labeling: res, final: res.label, error: undefined });
      },
    );
    setRunning(false);
  };

  const startRound = async () => {
    const batch = selectBatch(dataset, size); // tool select
    if (!batch.length) return;
    const roundNo = (rounds.at(-1)?.round ?? 0) + 1;
    setRounds((rs) => [...rs, { round: roundNo, rubricVersion: rubric.version, items: batch.map((example) => ({ example })), committed: false }]);
    await labelItems(roundNo, batch, batch.map((_, i) => i));
  };

  const commit = () => {
    if (!current) return;
    const labels: Record<string, string> = {};
    for (const it of current.items) if (it.final) labels[it.example.id] = it.final;
    onCommit(labels);
    setRounds((rs) => rs.map((r) => (r.round === current.round ? { ...r, committed: true } : r)));
  };

  return (
    <div className="batch">
      <section className="card">
        <div className="panel-head">
          <h3>Review a batch</h3>
          <span className="muted small">{remaining} unconfirmed rows left</span>
        </div>
        <p className="muted small">
          The labeler applies the current rubric (v{rubric.version}) to the next unconfirmed rows. Correct any label, then confirm
          the batch: the labels are written into the dataset and become examples for the labeler.
        </p>
        {!current && (
          <div className="row gap">
            <label className="row gap small">
              Batch size
              <input type="number" min={1} max={50} value={size} onChange={(e) => setSize(Math.max(1, Number(e.target.value)))} />
            </label>
            <button className="btn primary" onClick={startRound} disabled={!remaining || running}>
              {past.length ? "Label next batch" : "Label a batch"}
            </button>
          </div>
        )}
      </section>

      {current && (
        <section className="card">
          <div className="panel-head">
            <h3>
              Round {current.round} <span className="muted small">rubric v{current.rubricVersion}</span>
            </h3>
            {running && <Spinner text="Labeling…" />}
          </div>
          <table className="review">
            <tbody>
              {current.items.map((it, i) => (
                <tr key={it.example.id}>
                  <td className="text-cell">
                    <div>{it.example.text}</div>
                    {it.labeling && <div className="rationale small">{it.labeling.rationale}</div>}
                    {it.labeling?.matchedRuleIds.length ? (
                      <div className="small muted">rules: {it.labeling.matchedRuleIds.join(", ")}</div>
                    ) : null}
                  </td>
                  <td className="label-cell">
                    {it.error ? (
                      <div className="error small">
                        {it.error}{" "}
                        <button className="btn small" onClick={() => labelItems(current.round, current.items.map((x) => x.example), [i])}>
                          Retry
                        </button>
                      </div>
                    ) : !it.labeling ? (
                      <Spinner text="" />
                    ) : (
                      <LabelChoice
                        labels={dataset.labels}
                        value={it.final ?? null}
                        suggested={it.labeling.label}
                        onChange={(l) => patchItem(current.round, i, { final: l })}
                      />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="row gap">
            <button className="btn primary" disabled={running || !current.items.some((x) => x.final)} onClick={commit}>
              Confirm labels into dataset
            </button>
            <button
              className="btn ghost"
              disabled={running}
              onClick={() => setRounds((rs) => rs.filter((r) => r.round !== current.round))}
            >
              Discard round
            </button>
            <span className="small muted">
              {current.items.filter((x) => x.labeling && x.final !== x.labeling.label).length} corrected
            </span>
          </div>
        </section>
      )}

      {past.length > 0 && (
        <section className="card">
          <h3>Earlier rounds</h3>
          <table className="data compact">
            <thead>
              <tr>
                <th>round</th>
                <th>rubric</th>
                <th>rows</th>
                <th>kept as labeled</th>
              </tr>
            </thead>
            <tbody>
              {[...past].reverse().map((r) => {
                const done = r.items.filter((x) => x.labeling && x.final);
                const kept = done.filter((x) => x.final === x.labeling!.label).length;
                return (
                  <tr key={r.round}>
                    <td>{r.round}</td>
                    <td>v{r.rubricVersion}</td>
                    <td>{r.items.length}</td>
                    <td>
                      {kept}/{done.length}{" "}
                      <span className="bar">
                        <span style={{ width: `${done.length ? (100 * kept) / done.length : 0}%` }} />
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <details>
            <summary className="small">Show corrections</summary>
            <ul className="small">
              {past.flatMap((r) =>
                r.items
                  .filter((x) => x.labeling && x.final && x.final !== x.labeling.label)
                  .map((x) => (
                    <li key={`${r.round}-${x.example.id}`}>
                      R{r.round}: “{x.example.text.slice(0, 80)}” <LabelBadge label={x.labeling!.label} labels={dataset.labels} /> →{" "}
                      <LabelBadge label={x.final!} labels={dataset.labels} />
                    </li>
                  )),
              )}
            </ul>
          </details>
        </section>
      )}
    </div>
  );
}
