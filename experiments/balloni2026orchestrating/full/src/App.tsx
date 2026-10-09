import { useState } from 'react';
import type {
  InpaintSettings,
  MetaPrompt,
  Object3D,
  OptimizedPrompt,
  QuestionGraph,
  Score,
  View,
  ViewAnswers,
  ViewPrompt,
  Viewpoint,
} from '../shared/types';
import { DEFAULT_SETTINGS } from '../shared/types';
import { post, readFileAsDataUrl, toPng } from './api';
import { strokesToMask } from './components/MaskCanvas';
import { Refine, type RefineResult, type Round } from './components/Refine';
import { ViewCard } from './components/ViewCard';
import { Viewer3D } from './components/Viewer3D';

type StepStatus = 'idle' | 'running' | 'done' | 'error';
const P1_STEPS = [
  ['model_1 generate', 'Generate six views'],
  ['model_2 extract', 'Describe each viewpoint'],
  ['model_2 decompose', 'Build question graphs'],
  ['model_3 evaluate', 'Answer questions per view'],
  ['tool_1 evaluate', 'Score consistency'],
  ['tool_1 compose', 'Compose meta-prompts'],
  ['model_2 modify', 'Optimize weak prompts'],
] as const;

export default function App() {
  // Process 1 inputs
  const [referenceImage, setReferenceImage] = useState<string>();
  const [description, setDescription] = useState('');
  // Process 1 state
  const [steps, setSteps] = useState<StepStatus[]>(P1_STEPS.map(() => 'idle'));
  const [p1Error, setP1Error] = useState<string>();
  const [views, setViews] = useState<View[]>(); // views_1
  const [viewPrompts, setViewPrompts] = useState<ViewPrompt[]>();
  const [questionGraphs, setQuestionGraphs] = useState<QuestionGraph[]>();
  const [answers, setAnswers] = useState<ViewAnswers[]>();
  const [scores, setScores] = useState<Score[]>();
  const [metaPrompts, setMetaPrompts] = useState<MetaPrompt[]>();
  const [optimizedPrompts, setOptimizedPrompts] = useState<OptimizedPrompt[]>();
  // Process 2 state
  const [selectedViews, setSelectedViews] = useState<Viewpoint[]>([]);
  const [inpaintPrompt, setInpaintPrompt] = useState('');
  const [maskStrokes, setMaskStrokes] = useState<Partial<Record<Viewpoint, string>>>({});
  const [settings, setSettings] = useState<InpaintSettings>(DEFAULT_SETTINGS);
  const [p2Busy, setP2Busy] = useState(false);
  const [p2Error, setP2Error] = useState<string>();
  const [pending, setPending] = useState<Round>();
  const [rounds, setRounds] = useState<Round[]>([]);
  // Process 3 state
  const [acceptedViews, setAcceptedViews] = useState<View[]>(); // views_2 accepted
  const [object3d, setObject3d] = useState<Object3D>();
  const [p3Busy, setP3Busy] = useState(false);
  const [p3Error, setP3Error] = useState<string>();

  const p1Running = steps.includes('running');
  const p1Done = steps.every((s) => s === 'done');
  const stage = acceptedViews ? 3 : p1Done ? 2 : 1;

  const mark = (i: number, s: StepStatus) => setSteps((prev) => prev.map((x, j) => (j === i ? s : x)));

  async function step<T>(i: number, fn: () => Promise<T>): Promise<T> {
    mark(i, 'running');
    try {
      const r = await fn();
      mark(i, 'done');
      return r;
    } catch (e) {
      mark(i, 'error');
      throw e;
    }
  }

  /** Process 1 — triggered by the Generate button. */
  async function runProcess1() {
    if (!referenceImage || !description.trim()) return;
    setP1Error(undefined);
    setSteps(P1_STEPS.map(() => 'idle'));
    setViews(undefined);
    setViewPrompts(undefined);
    setQuestionGraphs(undefined);
    setAnswers(undefined);
    setScores(undefined);
    setMetaPrompts(undefined);
    setOptimizedPrompts(undefined);
    setSelectedViews([]);
    setMaskStrokes({});
    setPending(undefined);
    setRounds([]);
    setAcceptedViews(undefined);
    setObject3d(undefined);
    try {
      // model_2 is a text-only model, so extract/decompose need only the description: run them while model_1 draws.
      const viewsP = step(0, () => post<{ views: View[] }>('/api/p1/generate', { referenceImage, description })).then((r) => {
        setViews(r.views);
        return r.views;
      });
      const textP = (async () => {
        const vp = await step(1, () => post<{ viewPrompts: ViewPrompt[] }>('/api/p1/extract', { description }));
        setViewPrompts(vp.viewPrompts);
        const qg = await step(2, () => post<{ questionGraphs: QuestionGraph[] }>('/api/p1/decompose', { viewPrompts: vp.viewPrompts }));
        setQuestionGraphs(qg.questionGraphs);
        return { viewPrompts: vp.viewPrompts, questionGraphs: qg.questionGraphs };
      })();
      const [v1, { viewPrompts: vps, questionGraphs: qgs }] = await Promise.all([viewsP, textP]);
      const ans = await step(3, () => post<{ answers: ViewAnswers[] }>('/api/p1/answer', { views: v1, questionGraphs: qgs }));
      setAnswers(ans.answers);
      const sc = await step(4, () => post<{ scores: Score[] }>('/api/p1/score', { questionGraphs: qgs, answers: ans.answers }));
      setScores(sc.scores);
      const mp = await step(5, () => post<{ metaPrompts: MetaPrompt[] }>('/api/p1/meta', { viewPrompts: vps, scores: sc.scores, questionGraphs: qgs }));
      setMetaPrompts(mp.metaPrompts);
      const op = await step(6, () =>
        mp.metaPrompts.length
          ? post<{ optimizedPrompts: OptimizedPrompt[] }>('/api/p1/optimize', { metaPrompts: mp.metaPrompts })
          : Promise.resolve({ optimizedPrompts: [] }),
      );
      setOptimizedPrompts(op.optimizedPrompts);
    } catch (e) {
      setP1Error(e instanceof Error ? e.message : String(e));
    }
  }

  /** Process 2 — tool_2 compose → model_4 modify → tool_2 decompose → tool_2 compose. */
  async function runRefine() {
    if (!views) return;
    setP2Busy(true);
    setP2Error(undefined);
    try {
      const masks: Partial<Record<Viewpoint, string>> = {};
      for (const vp of selectedViews) if (maskStrokes[vp]) masks[vp] = await strokesToMask(maskStrokes[vp]!);
      const result = await post<RefineResult>('/api/p2/refine', { views, selectedViews, masks, inpaintPrompt, settings });
      setPending({ n: rounds.length + 1, selected: selectedViews, inpaintPrompt, settings: result.settings, result });
    } catch (e) {
      setP2Error(e instanceof Error ? e.message : String(e));
    } finally {
      setP2Busy(false);
    }
  }

  /** decision_1 = accept → process 3 starts from views_2. */
  async function accept(views2: View[], round?: Round) {
    if (round) setRounds((r) => [...r, { ...round, decision: 'accept' }]);
    setPending(undefined);
    setAcceptedViews(views2);
    setP3Busy(true);
    setP3Error(undefined);
    setObject3d(undefined);
    try {
      const r = await post<{ object3d: Object3D }>('/api/p3/reconstruct', { views: views2 });
      setObject3d(r.object3d);
    } catch (e) {
      setP3Error(e instanceof Error ? e.message : String(e));
    } finally {
      setP3Busy(false);
    }
  }

  /** decision_1 = reject → [human modify] loops back to views_1 + scores_1 + optimized_prompts_1, keeping masks/prompt/settings. */
  function reject() {
    if (pending) setRounds((r) => [...r, { ...pending, decision: 'reject' }]);
    setPending(undefined);
  }

  function backToRefine() {
    setAcceptedViews(undefined);
    setObject3d(undefined);
    setP3Error(undefined);
  }

  const toggle = (vp: Viewpoint) => setSelectedViews((s) => (s.includes(vp) ? s.filter((x) => x !== vp) : [...s, vp]));

  return (
    <div className="app">
      <header>
        <h1>System X</h1>
        <span className="muted">reference image + description → multi-view → refine → 3D</span>
        <span className="spacer" />
        <ol className="stepper">
          {['Generate & evaluate', 'Refine views', '3D object'].map((s, i) => (
            <li key={s} className={stage === i + 1 ? 'current' : stage > i + 1 ? 'done' : ''}>
              <span>{i + 1}</span> {s}
            </li>
          ))}
        </ol>
      </header>

      <div className="layout">
        <aside>
          <section className="panel">
            <h2>Input</h2>
            <label
              className={`drop ${referenceImage ? 'has' : ''}`}
              onDragOver={(e) => e.preventDefault()}
              onDrop={async (e) => {
                e.preventDefault();
                const f = e.dataTransfer.files[0];
                if (f) setReferenceImage(await toPng(await readFileAsDataUrl(f)));
              }}
            >
              {referenceImage ? <img src={referenceImage} alt="reference" /> : <span>Drop a reference image or click to upload</span>}
              <input
                type="file"
                accept="image/*"
                hidden
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (f) setReferenceImage(await toPng(await readFileAsDataUrl(f)));
                }}
              />
            </label>
            <label className="field">
              <span>Description</span>
              <textarea
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="e.g. a ceramic coffee mug, matte teal glaze, white rim, a round handle on the right and a small star logo on the front"
              />
            </label>
            <button className="primary wide" disabled={!referenceImage || !description.trim() || p1Running || p2Busy || p3Busy} onClick={runProcess1}>
              {p1Running ? 'Running…' : views ? 'Regenerate views' : 'Generate views'}
            </button>
          </section>

          <section className="panel">
            <h2>Generation & evaluation</h2>
            <ol className="steps">
              {P1_STEPS.map(([actor, label], i) => (
                <li key={actor + label} className={steps[i]}>
                  <span className="dot" />
                  <span>
                    {label}
                    <br />
                    <code>
                      [{actor}]{['model_1 generate', 'model_2 extract', 'model_2 decompose', 'model_2 modify'].includes(actor) ? '~' : ''}
                    </code>
                  </span>
                </li>
              ))}
            </ol>
            {p1Error && <p className="error">{p1Error}</p>}
            {metaPrompts && metaPrompts.length > 0 && (
              <details className="small">
                <summary>Meta-prompts ({metaPrompts.length})</summary>
                {metaPrompts.map((m) => (
                  <pre key={m.viewpoint} className="meta">
                    {m.text}
                  </pre>
                ))}
              </details>
            )}
            {p1Done && metaPrompts?.length === 0 && <p className="small muted">All views passed every check — no prompts to optimize.</p>}
          </section>
        </aside>

        <main>
          {!views && !p1Running && (
            <div className="empty">
              <p>Upload a reference image and describe the object, then generate six views.</p>
            </div>
          )}
          {(views || p1Running) && stage < 3 && (
            <section className="panel">
              <h2>
                Views <span className="muted small">{p1Done ? 'click views to select them for refinement' : ''}</span>
              </h2>
              <div className="view-grid">
                {views
                  ? views.map((v) => (
                      <ViewCard
                        key={v.viewpoint}
                        view={v}
                        viewPrompt={viewPrompts?.find((x) => x.viewpoint === v.viewpoint)}
                        graph={questionGraphs?.find((x) => x.viewpoint === v.viewpoint)}
                        answers={answers?.find((x) => x.viewpoint === v.viewpoint)}
                        score={scores?.find((x) => x.viewpoint === v.viewpoint)}
                        optimized={optimizedPrompts?.find((x) => x.viewpoint === v.viewpoint)}
                        selectable={p1Done && !pending && !p2Busy}
                        selected={selectedViews.includes(v.viewpoint)}
                        onToggle={() => toggle(v.viewpoint)}
                      />
                    ))
                  : Array.from({ length: 6 }, (_, i) => <div key={i} className="view-card skeleton" />)}
              </div>
            </section>
          )}

          {p1Done && views && scores && optimizedPrompts && stage === 2 && (
            <>
              <Refine
                views={views}
                selected={selectedViews}
                scores={scores}
                optimizedPrompts={optimizedPrompts}
                inpaintPrompt={inpaintPrompt}
                setInpaintPrompt={setInpaintPrompt}
                maskStrokes={maskStrokes}
                setMaskStroke={(vp, s) => setMaskStrokes((m) => ({ ...m, [vp]: s }))}
                settings={settings}
                setSettings={setSettings}
                busy={p2Busy}
                pending={pending}
                rounds={rounds}
                onRun={runRefine}
                onAccept={() => pending && accept(pending.result.views2, pending)}
                onReject={reject}
                onAcceptWithoutEdits={() => accept(views)}
              />
              {p2Error && <p className="error">{p2Error}</p>}
            </>
          )}

          {stage === 3 && acceptedViews && (
            <section className="panel">
              <h2>
                3D object <span className="muted small">[model_5 translate]</span>
              </h2>
              <div className="strip">
                {acceptedViews.map((v) => (
                  <img key={v.viewpoint} src={v.png} alt={v.viewpoint} />
                ))}
              </div>
              {p3Busy && <div className="loading">Reconstructing the object from six views…</div>}
              {p3Error && (
                <p className="error">
                  {p3Error} <button onClick={() => accept(acceptedViews)}>Retry</button>
                </p>
              )}
              {object3d && <Viewer3D object3d={object3d} />}
              <div className="actions">
                <button className="ghost" onClick={backToRefine} disabled={p3Busy}>
                  ← Back to refinement
                </button>
                {object3d && (
                  <button className="ghost" onClick={() => accept(acceptedViews)} disabled={p3Busy}>
                    Reconstruct again
                  </button>
                )}
              </div>
            </section>
          )}
        </main>
      </div>
    </div>
  );
}
