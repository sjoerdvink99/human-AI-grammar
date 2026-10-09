import { useState } from 'react';
import type { Evaluation, Experiment, ExperimentSettings } from '../../../shared/types';
import { useApp } from '../App';
import { api } from '../api';
import { COLORS, StackedBars, fmtKappa, fmtPct } from '../components/charts';
import { Progress, VerdictBadge } from '../components/common';
import { EvaluationDetail } from '../components/Results';
import { MODEL_OPTIONS, ModelSelect } from '../panels/PromptsPanel';

/** experiment_filter / agreement_filter (selection record) */
type Filter =
  | { kind: 'winner'; criterionId: string; value: string }
  | { kind: 'consistency'; criterionId: string; value: string }
  | { kind: 'agreement'; criterionId: string; value: string };

/** Processes 12 & 13, tool_1 select: filter samples by the chosen category. */
export function filterSamples(exp: Experiment, f: Filter): string[] {
  if (f.kind === 'agreement')
    return exp.interRaterComparisons.filter((c) => c.criterionId === f.criterionId && c.category === f.value).map((c) => c.inputId);
  return exp.comparisons
    .filter((c) => c.criterionId === f.criterionId && (f.kind === 'winner' ? c.winner === f.value : c.consistency === f.value))
    .map((c) => c.inputId);
}

/** Processes 10–13. */
export function ExperimentView() {
  const { ws, editable, flush, refresh, setError } = useApp();
  const [settings, setSettings] = useState<ExperimentSettings>({
    sampleCount: Math.min(20, ws.dataset.inputs.length || 20),
    trials: 3,
    generatorModel: editable.evaluationSettings.generatorModel,
    evaluatorModel: editable.evaluationSettings.evaluatorModel,
    alternativeEvaluatorModel: '',
  });
  const [viewId, setViewId] = useState<string | null>(null);
  const exp = ws.experiments.find((e) => e.id === viewId) ?? ws.experiments[ws.experiments.length - 1];
  const callCount =
    settings.sampleCount * 2 + settings.sampleCount * settings.trials * (settings.alternativeEvaluatorModel ? 2 : 1);

  const start = async () => {
    try {
      await flush();
      const e = await api.startExperiment(settings);
      setViewId(e.id);
      await refresh();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="page">
      <section className="card">
        <h3>Configure experiment</h3>
        <p className="small muted">
          Uses the current prompts ({editable.promptTemplates.map((t) => t.name).join(' vs ')}) and {editable.criteria.length} criteria. Inputs are sampled for
          diversity across the dataset’s clusters.
        </p>
        <div className="row wrap settings">
          <label>
            Samples
            <input type="number" className="num" min={1} max={ws.dataset.inputs.length || 1} value={settings.sampleCount} onChange={(e) => setSettings({ ...settings, sampleCount: Number(e.target.value) })} />
          </label>
          <label>
            Trials
            <input type="number" className="num" min={1} max={10} value={settings.trials} onChange={(e) => setSettings({ ...settings, trials: Number(e.target.value) })} />
          </label>
          <label>
            Generator <ModelSelect value={settings.generatorModel} onChange={(v) => setSettings({ ...settings, generatorModel: v })} />
          </label>
          <label>
            Evaluator <ModelSelect value={settings.evaluatorModel} onChange={(v) => setSettings({ ...settings, evaluatorModel: v })} />
          </label>
          <label>
            Alternative evaluator
            <select value={settings.alternativeEvaluatorModel} onChange={(e) => setSettings({ ...settings, alternativeEvaluatorModel: e.target.value })}>
              <option value="">none</option>
              {MODEL_OPTIONS.filter((m) => m !== settings.evaluatorModel).map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>
          <div className="spacer" />
          <span className="small muted">≈ {callCount} model calls</span>
          <button className="primary" disabled={ws.dataset.status !== 'ready' || ws.experiments.some((e) => e.status === 'running')} onClick={start}>
            Run experiment
          </button>
        </div>
        {ws.dataset.status !== 'ready' && <p className="small warn">Upload a dataset in the Workspace first.</p>}
      </section>

      {ws.experiments.length > 1 && (
        <div className="rounds">
          <span className="small muted">Experiments:</span>
          {ws.experiments.map((e, i) => (
            <button key={e.id} className={`chip${e.id === exp?.id ? ' active' : ''}`} onClick={() => setViewId(e.id)}>
              {i + 1} · {e.settings.sampleCount}×{e.settings.trials}
              {e.status === 'running' ? ' …' : ''}
            </button>
          ))}
        </div>
      )}
      {exp && <ExperimentResults key={exp.id} exp={exp} />}
    </div>
  );
}

function ExperimentResults({ exp }: { exp: Experiment }) {
  const [filter, setFilter] = useState<Filter | null>(null);
  const [detail, setDetail] = useState<{ inputId: string; criterionId: string; alt: boolean } | null>(null);
  const crit = (id: string) => exp.criteria.find((c) => c.id === id)?.name ?? id;
  const labels = { A: exp.promptTemplates[0].name, B: exp.promptTemplates[1].name };
  const select = (kind: Filter['kind']) => (criterionId: string, value: string) => setFilter({ kind, criterionId, value });
  const sel = (kind: Filter['kind']) => (filter?.kind === kind ? { row: filter.criterionId, segment: filter.value } : null);
  const ids = filter ? filterSamples(exp, filter) : [];

  return (
    <>
      {exp.status === 'running' && <Progress {...exp.progress} />}
      {exp.error && <div className="error-inline">{exp.error}</div>}
      {exp.status === 'done' && (
        <div className="exp-grid">
          <section className="card">
            <h4>Comparative performance</h4>
            <p className="small muted">Majority verdict across {exp.settings.trials} trial(s), {exp.inputs.length} samples, evaluator {exp.settings.evaluatorModel}.</p>
            <StackedBars
              legend={[
                { label: `${labels.A} better`, color: COLORS.A },
                { label: 'Tie', color: COLORS.tie },
                { label: `${labels.B} better`, color: COLORS.B },
              ]}
              onSelect={select('winner')}
              selected={sel('winner')}
              rows={exp.criteria.map((c) => {
                const p = exp.performance.find((x) => x.criterionId === c.id);
                return {
                  key: c.id,
                  label: c.name,
                  segments: [
                    { key: 'A', label: `${labels.A} better`, value: p?.A ?? 0, color: COLORS.A },
                    { key: 'tie', label: 'Tie', value: p?.tie ?? 0, color: COLORS.tie },
                    { key: 'B', label: `${labels.B} better`, value: p?.B ?? 0, color: COLORS.B },
                  ],
                  extra: p && <span className="small muted">avg {p.meanScoreA.toFixed(1)} vs {p.meanScoreB.toFixed(1)}</span>,
                };
              })}
            />
          </section>
          <section className="card">
            <h4>Test–retest reliability</h4>
            <p className="small muted">Do repeated trials of the same evaluator agree? κ = Fleiss’ kappa across trials.</p>
            {exp.settings.trials < 2 ? (
              <p className="muted small">Needs at least 2 trials.</p>
            ) : (
              <StackedBars
                legend={[
                  { label: 'Consistent', color: COLORS.consistent },
                  { label: 'Inconsistent', color: COLORS.inconsistent },
                ]}
                onSelect={select('consistency')}
                selected={sel('consistency')}
                rows={exp.criteria.map((c) => {
                  const t = exp.testRetest.find((x) => x.criterionId === c.id);
                  const cs = exp.comparisons.filter((x) => x.criterionId === c.id);
                  return {
                    key: c.id,
                    label: c.name,
                    segments: [
                      { key: 'consistent', label: 'Consistent', value: cs.filter((x) => x.consistency === 'consistent').length, color: COLORS.consistent },
                      { key: 'inconsistent', label: 'Inconsistent', value: cs.filter((x) => x.consistency === 'inconsistent').length, color: COLORS.inconsistent },
                    ],
                    extra: t && (
                      <span className="small">
                        {fmtPct(t.percentConsistent)} · κ {fmtKappa(t.fleissKappa)}
                      </span>
                    ),
                  };
                })}
              />
            )}
          </section>
          {exp.settings.alternativeEvaluatorModel && (
            <section className="card">
              <h4>
                Inter-rater reliability · {exp.settings.evaluatorModel} vs {exp.settings.alternativeEvaluatorModel}
              </h4>
              <p className="small muted">Agreement of majority verdicts; κ = Fleiss’ kappa over all trials of both evaluators. Partial = one says tie.</p>
              <StackedBars
                legend={[
                  { label: '✓ Agree', color: COLORS.agree },
                  { label: '~ Partial', color: COLORS.partial },
                  { label: '✗ Disagree', color: COLORS.disagree },
                ]}
                onSelect={select('agreement')}
                selected={sel('agreement')}
                rows={exp.criteria.map((c) => {
                  const r = exp.interRaterReliability.find((x) => x.criterionId === c.id);
                  const cs = exp.interRaterComparisons.filter((x) => x.criterionId === c.id);
                  const n = (k: string) => cs.filter((x) => x.category === k).length;
                  return {
                    key: c.id,
                    label: c.name,
                    segments: [
                      { key: 'agree', label: 'Agree', value: n('agree'), color: COLORS.agree },
                      { key: 'partial', label: 'Partial', value: n('partial'), color: COLORS.partial },
                      { key: 'disagree', label: 'Disagree', value: n('disagree'), color: COLORS.disagree },
                    ],
                    extra: r && (
                      <span className="small">
                        {fmtPct(r.percentAgreement)} · κ {fmtKappa(r.fleissKappa)}
                      </span>
                    ),
                  };
                })}
              />
            </section>
          )}
        </div>
      )}
      {exp.status === 'running' && (
        <p className="small muted">
          {exp.outputs.length} outputs generated · {exp.evaluations.length + exp.alternativeEvaluations.length} judgments so far. Statistics appear when the
          experiment finishes.
        </p>
      )}

      {filter && (
        <section className="card">
          <div className="row-between">
            <h4>
              {ids.length} sample(s) · {crit(filter.criterionId)} · {filter.value}
            </h4>
            <button className="ghost small" onClick={() => setFilter(null)}>
              Clear filter
            </button>
          </div>
          {ids.map((id) => (
            <FilteredSample
              key={id}
              exp={exp}
              inputId={id}
              criterionId={filter.criterionId}
              showAlt={filter.kind === 'agreement'}
              onOpen={(alt) => setDetail({ inputId: id, criterionId: filter.criterionId, alt })}
            />
          ))}
        </section>
      )}
      {detail && (
        <EvaluationDetail
          key={`${detail.inputId}${detail.criterionId}${detail.alt}`}
          run={{ ...exp, evaluations: detail.alt ? exp.alternativeEvaluations : exp.evaluations }}
          inputId={detail.inputId}
          criterionId={detail.criterionId}
          onClose={() => setDetail(null)}
        />
      )}
    </>
  );
}

/** filtered_experiment_samples / filtered_agreement_samples (artifact record)* */
function FilteredSample({
  exp,
  inputId,
  criterionId,
  showAlt,
  onOpen,
}: {
  exp: Experiment;
  inputId: string;
  criterionId: string;
  showAlt: boolean;
  onOpen: (alt: boolean) => void;
}) {
  const input = exp.inputs.find((i) => i.id === inputId);
  const out = (p: 'A' | 'B') => exp.outputs.find((o) => o.inputId === inputId && o.promptId === p)?.text ?? '';
  const judgments = (evals: Evaluation[]) =>
    evals.filter((e) => e.inputId === inputId && e.criterionId === criterionId).sort((a, b) => a.trial - b.trial);
  const row = (label: string, evals: Evaluation[], alt: boolean) => (
    <div className="judgments">
      <span className="small muted">{label}:</span>
      {judgments(evals).map((e) => (
        <button key={e.trial} className="ghost small" title={e.explanation} onClick={() => onOpen(alt)}>
          T{e.trial + 1} <VerdictBadge verdict={e.winner} small /> {e.scoreA}:{e.scoreB}
        </button>
      ))}
    </div>
  );
  return (
    <div className="val-sample">
      <div className="prose input-box">{input?.text}</div>
      <div className="two-col">
        <div className="prose clip-tall">
          <span className="pill pill-A">A</span> {out('A')}
        </div>
        <div className="prose clip-tall">
          <span className="pill pill-B">B</span> {out('B')}
        </div>
      </div>
      {row(exp.settings.evaluatorModel, exp.evaluations, false)}
      {showAlt && row(exp.settings.alternativeEvaluatorModel, exp.alternativeEvaluations, true)}
    </div>
  );
}
