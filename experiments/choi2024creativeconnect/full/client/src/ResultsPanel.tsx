// Processes 4 / 5 (merge with or without a reference arrangement) and 6 (more sketches).
import { useState } from 'react';
import type { Draft, Job, MergeResult, MoreSketchesResult } from '../../shared/types.ts';
import { merge, moreSketches, pollJob, svgUrl } from './api.ts';
import { JobProgress } from './JobProgress.tsx';
import { ArrangementOverlay } from './ArrangementOverlay.tsx';
import { imageItems, keywordItems, type Action, type BoardState } from './state.ts';

export function ResultsPanel({
  state,
  dispatch,
  onZoom,
}: {
  state: BoardState;
  dispatch: (a: Action) => void;
  onZoom: (d: Draft, aspect: number, title: string) => void;
}) {
  const mergeKeywords = keywordItems(state).filter((k) => state.selection.includes(k.id));
  const arrImage = imageItems(state).find((i) => i.reference.id === state.selectedArrangementRef);
  const [job, setJob] = useState<Job<MergeResult>>();
  const [error, setError] = useState<string>();
  const running = job?.status === 'running';

  // human select → model_4 generate~ … (process 4 if an arrangement is chosen, else process 5)
  const doMerge = async () => {
    setError(undefined);
    try {
      const j = await merge(mergeKeywords.map((k) => k.text), arrImage?.arrangement);
      const result = await pollJob(j, setJob);
      dispatch({ type: 'addResult', result });
      setJob(undefined);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div className="panel-body">
      <h3>Merge</h3>
      <div className="merge-summary">
        <div>
          <span className="label">Keywords to recombine</span>
          {mergeKeywords.length ? (
            <div className="chips">
              {mergeKeywords.map((k) => (
                <span key={k.id} className={`chip on chip-${k.source}`}>
                  {k.text}
                </span>
              ))}
            </div>
          ) : (
            <p className="hint">Click keyword notes on the board to select them (at least two).</p>
          )}
        </div>
        <div>
          <span className="label">Arrangement</span>
          {arrImage ? (
            <div className="arr-thumb">
              <div className="analysis-image small">
                <img src={arrImage.reference.url} alt="" />
                <ArrangementOverlay boxes={arrImage.arrangement.boxes} labels={false} />
              </div>
              <button onClick={() => dispatch({ type: 'selectArrangement', refId: null })}>Clear</button>
            </div>
          ) : (
            <p className="hint">None — layouts will be generated. Use “Use layout” on a reference to keep its arrangement.</p>
          )}
        </div>
      </div>
      <button className="primary wide" disabled={mergeKeywords.length < 2 || running} onClick={doMerge}>
        {running ? <><span className="spinner" /> Merging…</> : `Merge ${mergeKeywords.length} keywords${arrImage ? ' with layout' : ''}`}
      </button>
      {job && running && <JobProgress steps={job.steps} />}
      {error && <div className="error">{error}</div>}

      {state.results.map((r, n) => (
        <ResultRound key={r.id} result={r} round={state.results.length - n} dispatch={dispatch} onZoom={onZoom} />
      ))}
    </div>
  );
}

function ResultRound({
  result,
  round,
  dispatch,
  onZoom,
}: {
  result: MergeResult;
  round: number;
  dispatch: (a: Action) => void;
  onZoom: (d: Draft, aspect: number, title: string) => void;
}) {
  return (
    <section className="round">
      <header>
        <b>Round {round}</b> · {result.mode === 'with-arrangement' ? 'with reference layout' : 'generated layouts'}
        <div className="chips small">
          {result.mergeKeywords.map((k) => (
            <span key={k} className="chip on">
              {k}
            </span>
          ))}
        </div>
      </header>
      <div className="ideas">
        {result.ideas.map((idea, i) => (
          <IdeaCard key={i} result={result} index={i} dispatch={dispatch} onZoom={onZoom} />
        ))}
      </div>
    </section>
  );
}

type View = 'sketch' | 'image' | 'layout';

function IdeaCard({
  result,
  index,
  dispatch,
  onZoom,
}: {
  result: MergeResult;
  index: number;
  dispatch: (a: Action) => void;
  onZoom: (d: Draft, aspect: number, title: string) => void;
}) {
  const idea = result.ideas[index];
  const [view, setView] = useState<View>('sketch');
  const [job, setJob] = useState<Job<MoreSketchesResult>>();
  const [error, setError] = useState<string>();
  const canMore = result.mode === 'with-arrangement' && !!result.layoutVariants?.length;
  const remaining = (result.layoutVariants?.length ?? 0) - result.usedLayoutIndices.length;

  // Process 6: human select (this idea) → tool_3 select → model_4 match → model_5 → model_6.
  const more = async () => {
    setError(undefined);
    try {
      const j = await moreSketches(idea, result.layoutVariants!, result.usedLayoutIndices, result.aspect);
      const out = await pollJob(j, setJob);
      dispatch({ type: 'addMoreSketches', resultId: result.id, ideaIndex: index, drafts: out.drafts, usedLayoutIndices: out.usedLayoutIndices });
      setJob(undefined);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <article className="idea">
      <DraftView draft={idea.draft} aspect={result.aspect} view={view} onClick={() => onZoom(idea.draft, result.aspect, idea.description)} />
      <div className="view-toggle">
        {(['sketch', 'image', 'layout'] as View[]).map((v) => (
          <button key={v} className={view === v ? 'on' : ''} onClick={() => setView(v)}>
            {v}
          </button>
        ))}
      </div>
      <p className="desc">{idea.description}</p>
      <div className="chips small">
        {idea.objects.map((o) => (
          <span key={o} className="chip obj">
            {o}
          </span>
        ))}
      </div>
      {canMore && (
        <button className="wide" disabled={job?.status === 'running' || remaining <= 0} onClick={more}>
          {job?.status === 'running' ? <><span className="spinner" /> Sketching…</> : remaining <= 0 ? 'No more layouts' : 'More sketches'}
        </button>
      )}
      {job?.status === 'running' && <JobProgress steps={job.steps} />}
      {error && <div className="error">{error}</div>}
      {idea.moreSketches.length > 0 && (
        <div className="more-grid">
          {idea.moreSketches.map((d, k) => (
            <DraftView key={k} draft={d} aspect={result.aspect} view={view} onClick={() => onZoom(d, result.aspect, idea.description)} />
          ))}
        </div>
      )}
    </article>
  );
}

export function DraftView({ draft, aspect, view, onClick }: { draft: Draft; aspect: number; view: View; onClick?: () => void }) {
  return (
    <div className="draft" style={{ aspectRatio: String(Math.min(Math.max(aspect, 0.5), 2)) }} onClick={onClick}>
      {view === 'layout' ? (
        <ArrangementOverlay boxes={draft.placed} />
      ) : (
        <img src={svgUrl(view === 'sketch' ? draft.sketchSvg : draft.imageSvg)} alt={view} />
      )}
    </div>
  );
}
