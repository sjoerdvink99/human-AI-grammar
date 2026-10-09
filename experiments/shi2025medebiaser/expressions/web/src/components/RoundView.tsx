// Process 2 (refine with annotation masks, review, decide → loop) and process 3 (approve heatmaps → masks → train).
import { useEffect, useMemo, useState } from 'react';
import { IMAGE_SIZE, RANKING_CRITERIA, RANKING_LABELS, type MetricsTable, type RankingCriterion, type Round } from '../../../shared/types.ts';
import { encodeMask } from '../../../shared/translate.ts';
import { api } from '../api.ts';
import { ROLE_NAMES, type Ctx } from '../App.tsx';
import { pct, ProbBar } from './Charts.tsx';
import { HeatImage } from './HeatImage.tsx';
import { MaskEditor } from './MaskEditor.tsx';

type SplitName = 'train' | 'val' | 'test';

export function RoundView({ ctx, onRetrainSetup }: { ctx: Ctx; onRetrainSetup: () => void }) {
  const { state } = ctx;
  const latest = state.rounds[state.rounds.length - 1];
  const [roundId, setRoundId] = useState(latest?.id);
  const [full, setFull] = useState<Round | null>(null);
  useEffect(() => setRoundId(latest?.id), [latest?.id]);
  const summaryRound = state.rounds.find((r) => r.id === roundId) ?? latest;
  useEffect(() => {
    if (!summaryRound) return;
    if (summaryRound.full === false) api<Round>(`/rounds/${summaryRound.id}`).then(setFull);
    else setFull(null);
  }, [summaryRound?.id, summaryRound?.full]);
  const round = full && full.id === summaryRound?.id ? full : summaryRound;
  if (!round || !state.labels || !state.split) return <div className="view">Train a classifier first.</div>;
  const isOpen = round.id === latest.id && !round.decision && !round.approvalClassifierId;
  return (
    <div className="view with-side">
      <aside className="side">
        <h3>Rounds</h3>
        {state.rounds.map((r) => {
          const clf = state.classifiers.find((c) => c.id === r.classifierId);
          return (
            <button key={r.id} className={`round-item ${r.id === round.id ? 'on' : ''}`} onClick={() => setRoundId(r.id)}>
              <strong>Round {r.index}</strong> <span className="muted">classifier v{clf?.version}</span>
              <span className="muted">
                {r.decision ? (r.decision === 'accept' ? '✓ refined model accepted' : '✗ refined model rejected')
                  : r.approvalClassifierId ? '✓ trained on approved heatmaps'
                  : r.performanceMetrics ? 'awaiting review/decision'
                  : 'open'}
              </span>
              {r.performanceMetrics && (
                <span className="muted">F1 {pct(r.performanceMetrics.before.macro.f1)} → {pct(r.performanceMetrics.after.macro.f1)}</span>
              )}
            </button>
          );
        })}
        <button className="small" onClick={onRetrainSetup}>New base model…</button>
      </aside>
      <div className="content">
        <RoundBody key={round.id} ctx={ctx} round={round} isOpen={isOpen} />
      </div>
    </div>
  );
}

function RoundBody({ ctx, round, isOpen }: { ctx: Ctx; round: Round; isOpen: boolean }) {
  const { state, role } = ctx;
  const labels = state.labels!;
  const split = state.split!;
  const splitOf = useMemo(() => {
    const m = new Map<string, SplitName>();
    (['train', 'val', 'test'] as SplitName[]).forEach((s) => split[s].forEach((id) => m.set(id, s)));
    return m;
  }, [split]);
  const [heatLabel, setHeatLabel] = useState(round.focusLabel ?? labels.labelNames[0]);
  const [mode, setMode] = useState<'masks' | 'approve'>(round.approvedHeatmaps.length ? 'approve' : 'masks');
  const clf = state.classifiers.find((c) => c.id === round.classifierId);
  const isExpert = role === 'human_1';

  return (
    <>
      <section className="panel">
        <h2>
          Round {round.index}: predictions & heatmaps <span className="muted">model assign → tool translate · classifier v{clf?.version} ({round.predictions?.provider})</span>
        </h2>
        <PredictionsGallery round={round} heatLabel={heatLabel} setHeatLabel={setHeatLabel} splitOf={splitOf} ctx={ctx} />
      </section>

      <section className="panel">
        <div className="row">
          <h2 style={{ margin: 0 }}>Refine the classifier</h2>
          <span className="spacer" />
          <div className="segmented">
            <button className={mode === 'masks' ? 'on' : ''} onClick={() => setMode('masks')}>Correct attention with masks</button>
            <button className={mode === 'approve' ? 'on' : ''} onClick={() => setMode('approve')}>Approve good heatmaps</button>
          </div>
        </div>
        {!isOpen && <p className="muted">This round is closed. Its record is shown read-only.</p>}
        {isOpen && !isExpert && mode !== 'masks' && <p className="muted">Switch to the {ROLE_NAMES.human_1} to approve heatmaps.</p>}
      </section>

      {mode === 'masks' ? (
        <MaskFlow ctx={ctx} round={round} isOpen={isOpen} splitOf={splitOf} onFocus={setHeatLabel} />
      ) : (
        <ApproveFlow ctx={ctx} round={round} isOpen={isOpen} label={heatLabel} setLabel={setHeatLabel} />
      )}
    </>
  );
}

function LabelPicker({ labels, value, onChange, disabled }: { labels: string[]; value: string; onChange: (l: string) => void; disabled?: boolean }) {
  return (
    <div className="segmented">
      {labels.map((l) => (
        <button key={l} className={value === l ? 'on' : ''} onClick={() => onChange(l)} disabled={disabled}>{l}</button>
      ))}
    </div>
  );
}

function PredictionsGallery(props: { ctx: Ctx; round: Round; heatLabel: string; setHeatLabel: (l: string) => void; splitOf: Map<string, SplitName> }) {
  const { ctx, round, heatLabel, setHeatLabel, splitOf } = props;
  const labels = ctx.state.labels!;
  const [splitFilter, setSplitFilter] = useState<SplitName>('test');
  const [view, setView] = useState<'gallery' | 'table'>('gallery');
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [negative, setNegative] = useState(false);
  const [page, setPage] = useState(0);
  const li = labels.labelNames.indexOf(heatLabel);
  const preds = round.predictions;
  if (!preds || !round.heatmaps) return <p className="muted">Predictions for this round are not loaded.</p>;
  const t = preds.threshold;
  const ids = ctx.state.split![splitFilter].filter((id) => {
    if (!errorsOnly) return true;
    return (preds.rows[id][li] >= t ? 1 : 0) !== labels.rows[id][li];
  });
  const perPage = view === 'gallery' ? 30 : 60;
  const pageIds = ids.slice(page * perPage, (page + 1) * perPage);
  return (
    <>
      <div className="row wrap">
        <span className="muted">Heatmap for</span>
        <LabelPicker labels={labels.labelNames} value={heatLabel} onChange={(l) => { setHeatLabel(l); setPage(0); }} />
        <span className="muted">split</span>
        <div className="segmented">
          {(['train', 'val', 'test'] as SplitName[]).map((s) => (
            <button key={s} className={splitFilter === s ? 'on' : ''} onClick={() => { setSplitFilter(s); setPage(0); }}>{s}</button>
          ))}
        </div>
        <label className="small-label"><input type="checkbox" checked={errorsOnly} onChange={(e) => { setErrorsOnly(e.target.checked); setPage(0); }} /> errors for {heatLabel}</label>
        <label className="small-label"><input type="checkbox" checked={negative} onChange={(e) => setNegative(e.target.checked)} /> show negative evidence</label>
        <div className="segmented">
          <button className={view === 'gallery' ? 'on' : ''} onClick={() => setView('gallery')}>gallery</button>
          <button className={view === 'table' ? 'on' : ''} onClick={() => setView('table')}>table</button>
        </div>
        <span className="spacer" />
        <button className="small" disabled={page === 0} onClick={() => setPage(page - 1)}>‹</button>
        <span className="muted">{ids.length} images · page {page + 1}/{Math.max(1, Math.ceil(ids.length / perPage))}</span>
        <button className="small" disabled={(page + 1) * perPage >= ids.length} onClick={() => setPage(page + 1)}>›</button>
      </div>
      <p className="legend-line muted">
        <span className="swatch warm" /> evidence for “{heatLabel}” {negative && <><span className="swatch cool" /> evidence against</>} · bars: predicted probability (tick = threshold {t}), red = wrong
      </p>
      {view === 'gallery' ? (
        <div className="gallery">
          {pageIds.map((id) => (
            <div key={id} className="thumb">
              <HeatImage imageId={id} grid={round.heatmaps!.grids[id][li]} size={112} showNegative={negative} />
              <div className="probs">
                {labels.labelNames.map((l, i) => (
                  <div key={l} className={`prob-row ${i === li ? 'focus' : ''}`}>
                    <span className={labels.rows[id][i] ? 'truth yes' : 'truth'}>{l}</span>
                    <ProbBar p={preds.rows[id][i]} truth={labels.rows[id][i]} threshold={t} />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <table className="table compact">
          <thead>
            <tr><th>image</th><th>split</th>{labels.labelNames.map((l) => <th key={l}>{l}</th>)}</tr>
          </thead>
          <tbody>
            {pageIds.map((id) => (
              <tr key={id}>
                <td>{id}</td>
                <td>{splitOf.get(id)}</td>
                {labels.labelNames.map((l, i) => {
                  const p = preds.rows[id][i];
                  const wrong = (p >= t ? 1 : 0) !== labels.rows[id][i];
                  return (
                    <td key={l} className={wrong ? 'wrong-cell' : ''} title={`truth: ${labels.rows[id][i] ? 'present' : 'absent'}`}>
                      {(p * 100).toFixed(0)}% {labels.rows[id][i] ? '●' : '○'}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

function MaskFlow(props: { ctx: Ctx; round: Round; isOpen: boolean; splitOf: Map<string, SplitName>; onFocus: (l: string) => void }) {
  const { ctx, round, isOpen, onFocus } = props;
  const { state, role } = ctx;
  const labels = state.labels!;
  const isExpert = role === 'human_1';
  const canAct = isOpen && isExpert && !ctx.busy && !round.refinedClassifierId;
  const [focus, setFocus] = useState(round.focusLabel ?? labels.labelNames[0]);
  const [criterion, setCriterion] = useState<RankingCriterion>(round.rankingCriterion ?? 'highest_loss');
  const [checked, setChecked] = useState<Set<string>>(new Set(round.selectedImages));
  const [masks, setMasks] = useState<Record<string, string>>(round.annotationMasks);
  const [review, setReview] = useState(round.technicalReview ?? '');
  useEffect(() => setChecked(new Set(round.selectedImages)), [round.selectedImages.join()]);
  useEffect(() => setMasks(round.annotationMasks), [JSON.stringify(round.annotationMasks)]);
  const li = labels.labelNames.indexOf(round.focusLabel ?? focus);

  const call = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      await ctx.refresh();
    } catch (e) {
      ctx.setError(e instanceof Error ? e.message : String(e));
    }
  };

  const rank = () => call(() => api(`/rounds/${round.id}/rank`, { method: 'POST', json: { focusLabel: focus, rankingCriterion: criterion } }).then(() => onFocus(focus)));
  const saveSelection = () => call(() => api(`/rounds/${round.id}/selection`, { method: 'PUT', json: { imageIds: [...checked] } }));
  const retrain = async () => {
    try {
      await api(`/rounds/${round.id}/masks`, { method: 'PUT', json: { masks } });
    } catch (e) {
      return ctx.setError(String(e));
    }
    await ctx.startJob(`/rounds/${round.id}/retrain`);
  };
  const submitReview = () => call(() => api(`/rounds/${round.id}/review`, { method: 'PUT', json: { text: review } }));
  const decide = (decision: 'accept' | 'reject') => ctx.startJob(`/rounds/${round.id}/decision`, { decision });

  const selectionChanged = [...checked].sort().join() !== [...round.selectedImages].sort().join();
  const maskCount = Object.keys(masks).length;

  return (
    <>
      <section className="panel">
        <h2>Find problem cases <span className="muted">human_1 select focus label + ranking → tool rank</span></h2>
        <div className="row wrap">
          <span className="muted">Focus label</span>
          <LabelPicker labels={labels.labelNames} value={focus} onChange={setFocus} disabled={!canAct} />
          <span className="muted">Rank by</span>
          <div className="segmented">
            {RANKING_CRITERIA.map((c) => (
              <button key={c} className={criterion === c ? 'on' : ''} onClick={() => setCriterion(c)} disabled={!canAct}>{RANKING_LABELS[c]}</button>
            ))}
          </div>
          <button className="primary" onClick={rank} disabled={!canAct}>Rank training images</button>
        </div>
        {!isExpert && isOpen && !round.refinedClassifierId && <p className="muted">Switch to the {ROLE_NAMES.human_1} to rank and annotate.</p>}
        {round.rankedCases && (
          <>
            <p className="muted">
              {round.rankedCases.length} training images for “{round.focusLabel}” ranked by {RANKING_LABELS[round.rankingCriterion!].toLowerCase()}. Tick the ones to annotate.
            </p>
            {round.rankedCases.length === 0 ? (
              <p>No cases match this criterion. Try another one.</p>
            ) : (
              <div className="ranked">
                {round.rankedCases.map((c) => (
                  <label key={c.imageId} className={`ranked-item ${checked.has(c.imageId) ? 'checked' : ''}`}>
                    <input
                      type="checkbox"
                      checked={checked.has(c.imageId)}
                      disabled={!canAct}
                      onChange={(e) => {
                        const s = new Set(checked);
                        e.target.checked ? s.add(c.imageId) : s.delete(c.imageId);
                        setChecked(s);
                      }}
                    />
                    <span className="rank">#{c.rank}</span>
                    <HeatImage imageId={c.imageId} grid={round.heatmaps?.grids[c.imageId]?.[li]} size={84} />
                    <span className="ranked-meta">
                      <span>{c.truth ? 'has' : 'no'} {round.focusLabel}</span>
                      <ProbBar p={c.probability} truth={c.truth} threshold={state.trainingConfig.threshold} />
                      <span className="muted">p = {(c.probability * 100).toFixed(1)}% · score {c.score.toFixed(2)}</span>
                    </span>
                  </label>
                ))}
              </div>
            )}
            <div className="row">
              <button className="small" disabled={!canAct} onClick={() => setChecked(new Set(round.rankedCases!.slice(0, 8).map((c) => c.imageId)))}>tick top 8</button>
              <button className="small" disabled={!canAct} onClick={() => setChecked(new Set())}>clear</button>
              <button className="primary" disabled={!canAct || checked.size === 0 || !selectionChanged} onClick={saveSelection}>
                Annotate {checked.size} selected
              </button>
            </div>
          </>
        )}
      </section>

      {round.selectedImages.length > 0 && (
        <section className="panel">
          <h2>Draw where the model should look <span className="muted">human_1 specify → annotation masks</span></h2>
          <p className="muted">
            For each image, paint the region that really shows “{round.focusLabel}” (leave the mask empty if the label is absent: then no part of the image should count as evidence). Retraining penalises evidence for “{round.focusLabel}” outside the mask.
          </p>
          <div className="mask-grid">
            {round.selectedImages.map((id) => (
              <div key={id} className="mask-cell">
                <div className="muted">{id} · {labels.rows[id][li] ? `has ${round.focusLabel}` : `no ${round.focusLabel}`} {masks[id] ? '· ✓ mask' : ''}</div>
                <MaskEditor
                  imageId={id}
                  grid={round.heatmaps?.grids[id]?.[li] ?? null}
                  value={masks[id] ?? null}
                  disabled={!canAct}
                  onChange={(m) => {
                    const next = { ...masks };
                    if (m) next[id] = m;
                    else delete next[id];
                    setMasks(next);
                  }}
                />
                {!labels.rows[id][li] && canAct && (
                  <button className="small" onClick={() => setMasks({ ...masks, [id]: encodeMask(new Uint8Array(IMAGE_SIZE * IMAGE_SIZE)) })}>
                    mark “nothing here”
                  </button>
                )}
              </div>
            ))}
          </div>
          <div className="row">
            <button className="primary" disabled={!canAct || maskCount === 0} onClick={retrain}>
              Retrain with {maskCount} mask{maskCount === 1 ? '' : 's'}
            </button>
            <span className="muted">λ = {state.trainingConfig.attentionWeight}, {state.trainingConfig.epochs} epochs, from {state.trainingConfig.refineFrom === 'current' ? 'the current classifier' : 'scratch'}</span>
          </div>
        </section>
      )}

      {round.performanceMetrics && (
        <section className="panel">
          <h2>Results of the refined classifier <span className="muted">model assign → tool evaluate → tool translate</span></h2>
          <MetricsComparison before={round.performanceMetrics.before} after={round.performanceMetrics.after} />
          <h3>Attention before → after for “{round.focusLabel}”</h3>
          <p className="muted">Green outline: annotated mask. Percent = share of positive evidence inside the mask.</p>
          <div className="compare-grid">
            {round.attentionComparisons?.map((c) => (
              <div key={c.imageId} className="compare">
                <div className="muted">{c.kind === 'annotated' ? 'annotated' : 'test'} · {c.imageId}</div>
                <div className="row tight">
                  <figure><HeatImage imageId={c.imageId} grid={c.before} mask={c.mask} size={104} /><figcaption>before {c.insideBefore !== null ? `${pct(c.insideBefore)}%` : ''}</figcaption></figure>
                  <figure><HeatImage imageId={c.imageId} grid={c.after} mask={c.mask} size={104} /><figcaption>after {c.insideAfter !== null ? `${pct(c.insideAfter)}%` : ''}</figcaption></figure>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {round.performanceMetrics && (
        <section className="panel">
          <h2>Technical review <span className="muted">{ROLE_NAMES.human_2} evaluates</span></h2>
          {round.technicalReview && <blockquote>{round.technicalReview}</blockquote>}
          {isOpen && role === 'human_2' && (
            <>
              <textarea
                rows={4}
                value={review}
                placeholder="Assess the refined classifier: metric changes, whether attention moved to the right regions, overfitting to the masks, side effects on other labels…"
                onChange={(e) => setReview(e.target.value)}
              />
              <button className="primary" disabled={!review.trim()} onClick={submitReview}>{round.technicalReview ? 'Update review' : 'Submit review'}</button>
            </>
          )}
          {isOpen && role !== 'human_2' && !round.technicalReview && <p className="muted">Waiting for the ML reviewer. Switch role in the header to write the review.</p>}
        </section>
      )}

      {round.technicalReview && (
        <section className="panel">
          <h2>Decision <span className="muted">{ROLE_NAMES.human_1} evaluates → next round</span></h2>
          {round.decision ? (
            <p>{round.decision === 'accept' ? 'Accepted: the refined classifier became the current classifier.' : 'Rejected: the previous classifier was kept.'}</p>
          ) : isExpert ? (
            <div className="row">
              <button className="primary" disabled={ctx.busy} onClick={() => decide('accept')}>Accept refined classifier & start next round</button>
              <button disabled={ctx.busy} onClick={() => decide('reject')}>Keep previous classifier & start next round</button>
            </div>
          ) : (
            <p className="muted">Switch to the {ROLE_NAMES.human_1} to decide.</p>
          )}
        </section>
      )}
    </>
  );
}

function MetricsComparison({ before, after }: { before: MetricsTable; after: MetricsTable }) {
  const keys = ['precision', 'recall', 'f1', 'auc'] as const;
  const delta = (a: number, b: number) => {
    if (Number.isNaN(a) || Number.isNaN(b)) return null;
    const d = (b - a) * 100;
    return <span className={d > 0.05 ? 'up' : d < -0.05 ? 'down' : 'muted'}>{d > 0 ? '+' : ''}{d.toFixed(1)}</span>;
  };
  const rows = [...after.perLabel.map((m, i) => ({ label: m.label, a: before.perLabel[i], b: m })), { label: 'macro avg', a: before.macro, b: after.macro }];
  return (
    <table className="table metrics">
      <thead>
        <tr>
          <th>label (test)</th>
          <th>support</th>
          {keys.map((k) => <th key={k} colSpan={3}>{k}</th>)}
        </tr>
        <tr>
          <th /><th />
          {keys.map((k) => [<th key={k + 'b'} className="muted">before</th>, <th key={k + 'a'} className="muted">after</th>, <th key={k + 'd'} className="muted">Δ</th>])}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.label} className={r.label === 'macro avg' ? 'total' : ''}>
            <td>{r.label}</td>
            <td>{r.b.support}</td>
            {keys.map((k) => [
              <td key={k + 'b'}>{pct(r.a[k])}</td>,
              <td key={k + 'a'}>{pct(r.b[k])}</td>,
              <td key={k + 'd'}>{delta(r.a[k], r.b[k])}</td>,
            ])}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function ApproveFlow(props: { ctx: Ctx; round: Round; isOpen: boolean; label: string; setLabel: (l: string) => void }) {
  const { ctx, round, isOpen, label, setLabel } = props;
  const { state } = ctx;
  const labels = state.labels!;
  const li = labels.labelNames.indexOf(label);
  const canAct = isOpen && ctx.role === 'human_1' && !ctx.busy && !round.refinedClassifierId;
  const [approved, setApproved] = useState<Set<string>>(new Set(round.approvedHeatmaps.map((a) => `${a.imageId}|${a.label}`)));
  const [page, setPage] = useState(0);
  const preds = round.predictions;
  if (!preds || !round.heatmaps) return null;
  // training images that truly have the label and are predicted with it, most confident first
  const ids = state.split!.train
    .filter((id) => labels.rows[id][li] === 1)
    .sort((a, b) => preds.rows[b][li] - preds.rows[a][li]);
  const perPage = 30;
  const pageIds = ids.slice(page * perPage, (page + 1) * perPage);
  const toggle = (id: string) => {
    if (!canAct) return;
    const k = `${id}|${label}`;
    const s = new Set(approved);
    s.has(k) ? s.delete(k) : s.add(k);
    setApproved(s);
  };
  const submit = () =>
    ctx.startJob(`/rounds/${round.id}/approve`, {
      items: [...approved].map((k) => {
        const [imageId, l] = k.split('|');
        return { imageId, label: l };
      }),
    });
  return (
    <section className="panel">
      <h2>Approve heatmaps that look right <span className="muted">human_1 select → tool translate (heatmap → mask) → tool train</span></h2>
      <p className="muted">
        Click heatmaps whose evidence sits on the actual object. Each approved heatmap is thresholded at 50% of its peak into a mask, and the classifier is retrained so evidence stays inside those regions. The result becomes the current classifier and a new round starts.
      </p>
      {round.approvalClassifierId && <p>✓ Trained on {round.approvedHeatmaps.length} approved heatmaps; see the next round.</p>}
      <div className="row wrap">
        <LabelPicker labels={labels.labelNames} value={label} onChange={(l) => { setLabel(l); setPage(0); }} />
        <span className="spacer" />
        <button className="small" disabled={page === 0} onClick={() => setPage(page - 1)}>‹</button>
        <span className="muted">{ids.length} training images with “{label}”</span>
        <button className="small" disabled={(page + 1) * perPage >= ids.length} onClick={() => setPage(page + 1)}>›</button>
      </div>
      <div className="gallery">
        {pageIds.map((id) => {
          const on = approved.has(`${id}|${label}`);
          return (
            <button key={id} className={`thumb approvable ${on ? 'approved' : ''}`} onClick={() => toggle(id)} disabled={!canAct && !on}>
              <HeatImage imageId={id} grid={round.heatmaps!.grids[id][li]} size={112} />
              <span className="muted">p = {(preds.rows[id][li] * 100).toFixed(0)}% {on ? '✓ approved' : ''}</span>
            </button>
          );
        })}
      </div>
      <div className="row">
        <button className="primary" disabled={!canAct || approved.size === 0} onClick={submit}>
          Train with {approved.size} approved heatmap{approved.size === 1 ? '' : 's'}
        </button>
        {approved.size > 0 && <span className="muted">across labels: {[...new Set([...approved].map((k) => k.split('|')[1]))].join(', ')}</span>}
      </div>
    </section>
  );
}
