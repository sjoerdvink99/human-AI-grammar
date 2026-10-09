import { useState } from 'react';
import type { Comparison, Criterion, CriterionPerformance, Evaluation, Run } from '../../../shared/types';
import { COLORS, ScoreBars, StackedBars } from './charts';
import { HighlightedText, Progress, VerdictBadge } from './common';

/** performance_overview → stacked bars per criterion. */
export function PerformanceOverview({
  criteria,
  performance,
  labels = { A: 'Prompt A', B: 'Prompt B' },
}: {
  criteria: Criterion[];
  performance: CriterionPerformance[];
  labels?: { A: string; B: string };
}) {
  return (
    <StackedBars
      legend={[
        { label: `${labels.A} better`, color: COLORS.A },
        { label: 'Tie', color: COLORS.tie },
        { label: `${labels.B} better`, color: COLORS.B },
      ]}
      rows={criteria.map((c) => {
        const p = performance.find((x) => x.criterionId === c.id);
        return {
          key: c.id,
          label: c.name,
          segments: [
            { key: 'A', label: `${labels.A} better`, value: p?.A ?? 0, color: COLORS.A },
            { key: 'tie', label: 'Tie', value: p?.tie ?? 0, color: COLORS.tie },
            { key: 'B', label: `${labels.B} better`, value: p?.B ?? 0, color: COLORS.B },
          ],
          extra: p ? (
            <span className="small muted">
              avg {p.meanScoreA.toFixed(1)} vs {p.meanScoreB.toFixed(1)}
            </span>
          ) : null,
        };
      })}
    />
  );
}

/** Process 8, tool_1 extract: pull explanation, scores and evidence out of the selected evaluation. */
export function extractEvaluationDetail(selected: Evaluation) {
  return {
    explanation: selected.explanation,
    scores: { A: selected.scoreA, B: selected.scoreB },
    evidence: { A: selected.evidenceA, B: selected.evidenceB },
  };
}

/** Process 8: Inspect individual evaluations. */
export function EvaluationDetail({
  run,
  inputId,
  criterionId,
  onClose,
}: {
  run: Pick<Run, 'inputs' | 'outputs' | 'criteria' | 'evaluations'>;
  inputId: string;
  criterionId: string;
  onClose: () => void;
}) {
  const evals = run.evaluations.filter((e) => e.inputId === inputId && e.criterionId === criterionId).sort((a, b) => a.trial - b.trial);
  const [trial, setTrial] = useState(evals[0]?.trial ?? 0);
  const selected = evals.find((e) => e.trial === trial) ?? evals[0];
  const criterion = run.criteria.find((c) => c.id === criterionId);
  const input = run.inputs.find((i) => i.id === inputId);
  const outA = run.outputs.find((o) => o.inputId === inputId && o.promptId === 'A')?.text ?? '';
  const outB = run.outputs.find((o) => o.inputId === inputId && o.promptId === 'B')?.text ?? '';
  const detail = selected ? extractEvaluationDetail(selected) : null;

  return (
    <aside className="drawer">
      <div className="drawer-head">
        <div>
          <div className="eyebrow">Evaluation detail</div>
          <h3>{criterion?.name}</h3>
          <div className="small muted">{criterion?.description}</div>
        </div>
        <button className="ghost" onClick={onClose} aria-label="Close">
          ✕
        </button>
      </div>
      {evals.length > 1 && (
        <div className="segmented">
          {evals.map((e) => (
            <button key={e.trial} className={e.trial === trial ? 'active' : ''} onClick={() => setTrial(e.trial)}>
              Trial {e.trial + 1} <VerdictBadge verdict={e.winner} small />
            </button>
          ))}
        </div>
      )}
      {!detail ? (
        <p className="muted">Not evaluated yet.</p>
      ) : (
        <>
          <section>
            <div className="row-between">
              <VerdictBadge verdict={selected.winner} />
              <span className="small muted">evaluator: {selected.evaluator}</span>
            </div>
            <ScoreBars scoreA={detail.scores.A} scoreB={detail.scores.B} />
            <p className="explanation">{detail.explanation}</p>
          </section>
          <section>
            <div className="eyebrow">Input</div>
            <div className="prose input-box">{input?.text}</div>
          </section>
          <div className="two-col">
            <section>
              <div className="eyebrow">
                <span className="pill pill-A">A</span> Output · {detail.evidence.A.length} evidence
              </div>
              <HighlightedText text={outA} fragments={detail.evidence.A} variant="A" />
            </section>
            <section>
              <div className="eyebrow">
                <span className="pill pill-B">B</span> Output · {detail.evidence.B.length} evidence
              </div>
              <HighlightedText text={outB} fragments={detail.evidence.B} variant="B" />
            </section>
          </div>
        </>
      )}
    </aside>
  );
}

/** Grid of inputs × (outputs, per-criterion comparisons). Clicking a cell selects an evaluation. */
export function ResultsTable({
  run,
  comparisons,
  onSelect,
  selected,
  inputIds,
}: {
  run: Run | Pick<Run, 'inputs' | 'outputs' | 'criteria' | 'evaluations'>;
  comparisons: Comparison[];
  onSelect: (inputId: string, criterionId: string) => void;
  selected: { inputId: string; criterionId: string } | null;
  inputIds?: string[];
}) {
  const inputs = inputIds ? run.inputs.filter((i) => inputIds.includes(i.id)) : run.inputs;
  return (
    <div className="table-wrap">
      <table className="results">
        <thead>
          <tr>
            <th>Input</th>
            <th>
              <span className="pill pill-A">A</span> Output
            </th>
            <th>
              <span className="pill pill-B">B</span> Output
            </th>
            {run.criteria.map((c) => (
              <th key={c.id} className="crit-col" title={c.description}>
                {c.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {inputs.map((input) => {
            const a = run.outputs.find((o) => o.inputId === input.id && o.promptId === 'A');
            const b = run.outputs.find((o) => o.inputId === input.id && o.promptId === 'B');
            return (
              <tr key={input.id}>
                <td className="clip">{input.text}</td>
                <td className="clip">{a ? a.error ? <span className="err">{a.error}</span> : a.text : <span className="muted">generating…</span>}</td>
                <td className="clip">{b ? b.error ? <span className="err">{b.error}</span> : b.text : <span className="muted">generating…</span>}</td>
                {run.criteria.map((c) => {
                  const cmp = comparisons.find((x) => x.inputId === input.id && x.criterionId === c.id);
                  const isSel = selected?.inputId === input.id && selected.criterionId === c.id;
                  return (
                    <td key={c.id} className={`cell-verdict${isSel ? ' selected' : ''}`}>
                      {cmp ? (
                        <button className="cell-btn" onClick={() => onSelect(input.id, c.id)}>
                          <VerdictBadge verdict={cmp.winner} small />
                          <span className="small muted">
                            {cmp.meanScoreA.toFixed(1)} : {cmp.meanScoreB.toFixed(1)}
                          </span>
                          {cmp.trials > 1 && cmp.consistency === 'inconsistent' && (
                            <span className="small warn" title="Trials disagree">
                              ⚠ trials differ
                            </span>
                          )}
                        </button>
                      ) : (
                        <span className="muted small">…</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** A complete run result block: progress, overview, grid and detail drawer. */
export function RunResults({ run, labels }: { run: Run; labels?: { A: string; B: string } }) {
  const [selected, setSelected] = useState<{ inputId: string; criterionId: string } | null>(null);
  return (
    <div className="run-results">
      {run.status === 'running' && <Progress {...run.progress} />}
      {run.error && <div className="error-inline">{run.error}</div>}
      <div className="card">
        <h4>Performance overview</h4>
        <PerformanceOverview criteria={run.criteria} performance={run.performance} labels={labels} />
      </div>
      <ResultsTable
        run={run}
        comparisons={run.comparisons}
        selected={selected}
        onSelect={(inputId, criterionId) => setSelected({ inputId, criterionId })}
      />
      {selected && (
        <EvaluationDetail
          key={`${run.id}${selected.inputId}${selected.criterionId}`}
          run={run}
          inputId={selected.inputId}
          criterionId={selected.criterionId}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  );
}
