import { useRef, useState } from 'react';
import type { Annotation, Candidate, Doc, ExecResult, HistoricalContext, ImageInput, Summary } from '../../shared/types';
import { api, type CtxBody } from './api';
import { CodeBlock, CodeEditor } from './CodeEditor';
import { AnnotationCanvas, annotatedPng, svgSize, type Tool } from './AnnotationCanvas';
import { EXAMPLES } from './examples';

type StepKey = 'plans' | 'match' | 'summaries' | 'specs' | 'execute';
type Status = 'idle' | 'running' | 'done' | 'error';
const STEPS: { key: StepKey; label: string; actor: string }[] = [
  { key: 'plans', label: 'Plan look-ups', actor: 'model_2 generate' },
  { key: 'match', label: 'Match documentation', actor: 'tool_1 match' },
  { key: 'summaries', label: 'Summarise documents', actor: 'model_2 compose' },
  { key: 'specs', label: 'Generate candidate specs', actor: 'model_2 generate' },
  { key: 'execute', label: 'Compile & render', actor: 'tool_2 execute' },
];

/** One run of process 2 (round 0, from intent_1) or process 4 (rounds ≥1, from historical_context_1). */
interface Round {
  index: number;
  ctx: CtxBody;
  steps: Record<StepKey, Status>;
  error?: string;
  plans?: string[];
  documents?: Doc[];
  summaries?: Summary[];
  candidates?: Candidate[];
  views: Record<string, ExecResult>;
}

/** selected_spec / revised_spec (+ versions from process 5 edits) and selected_view / revised_view. */
interface Selection {
  round: number;
  candidate: Candidate;
  specVersions: string[];
  view: ExecResult;
}

const idleSteps = (): Record<StepKey, Status> => ({ plans: 'idle', match: 'idle', summaries: 'idle', specs: 'idle', execute: 'idle' });

function readFile(f: File): Promise<ImageInput> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res({ name: f.name, dataUrl: String(r.result) });
    r.onerror = () => rej(r.error);
    r.readAsDataURL(f);
  });
}

export default function App() {
  // ---- process 1 state
  const [question, setQuestion] = useState(EXAMPLES[0].question);
  const [defectiveSpec, setDefectiveSpec] = useState(EXAMPLES[0].spec);
  const [images, setImages] = useState<ImageInput[]>([]);
  const [intent, setIntent] = useState('');
  const [intentBusy, setIntentBusy] = useState(false);
  const [intentError, setIntentError] = useState('');

  // ---- processes 2 & 4 state
  const [rounds, setRounds] = useState<Round[]>([]);
  const [activeRound, setActiveRound] = useState(0);
  const roundsRef = useRef<Round[]>([]);
  const updateRound = (i: number, patch: Partial<Round> | ((r: Round) => Partial<Round>)) => {
    roundsRef.current = roundsRef.current.map((r) => (r.index === i ? { ...r, ...(typeof patch === 'function' ? patch(r) : patch) } : r));
    setRounds(roundsRef.current);
  };

  // ---- processes 3, 4, 5 state
  const [selection, setSelection] = useState<Selection | null>(null);
  const [tool, setTool] = useState<Tool>('rect');
  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const [feedbackText, setFeedbackText] = useState('');
  const [feedbackIntent, setFeedbackIntent] = useState<{ composed: string; edited: string } | null>(null);
  const [feedbackBusy, setFeedbackBusy] = useState(false);
  const [feedbackError, setFeedbackError] = useState('');
  const [history, setHistory] = useState<HistoricalContext | null>(null);
  const [specDraft, setSpecDraft] = useState('');
  const [compilerFeedback, setCompilerFeedback] = useState<ExecResult | null>(null);
  const [compiling, setCompiling] = useState(false);

  // ===== process 1: [model_1 translate]~
  async function translate() {
    setIntentBusy(true);
    setIntentError('');
    try {
      const { intent } = await api.translate(question, defectiveSpec, images);
      setIntent(intent);
    } catch (e) {
      setIntentError((e as Error).message);
    } finally {
      setIntentBusy(false);
    }
  }

  // ===== processes 2 & 4: plan → match → summarise → generate → execute
  async function runRound(i: number, from: StepKey = 'plans') {
    const order = STEPS.map((s) => s.key);
    const start = order.indexOf(from);
    const setStep = (k: StepKey, s: Status) => updateRound(i, (r) => ({ steps: { ...r.steps, [k]: s } }));
    const r = () => roundsRef.current.find((x) => x.index === i)!;
    let step: StepKey = from;
    updateRound(i, { error: undefined });
    try {
      if (start <= 0) {
        step = 'plans';
        setStep(step, 'running');
        const { plans } = await api.plans(r().ctx);
        updateRound(i, { plans });
        setStep(step, 'done');
      }
      if (start <= 1) {
        step = 'match';
        setStep(step, 'running');
        const { documents } = await api.match(r().plans!);
        updateRound(i, { documents });
        setStep(step, 'done');
      }
      if (start <= 2) {
        step = 'summaries';
        setStep(step, 'running');
        const { summaries } = await api.summaries(r().ctx, r().plans!, r().documents!);
        updateRound(i, { summaries });
        setStep(step, 'done');
      }
      if (start <= 3) {
        step = 'specs';
        setStep(step, 'running');
        const { candidates } = await api.specs(r().ctx, r().documents!, r().summaries!);
        updateRound(i, { candidates, views: {} });
        setStep(step, 'done');
      }
      step = 'execute';
      setStep(step, 'running');
      await Promise.all(
        r().candidates!.map(async (c) => {
          const v = await api.execute(c.spec);
          updateRound(i, (rr) => ({ views: { ...rr.views, [c.id]: v } }));
        }),
      );
      setStep(step, 'done');
    } catch (e) {
      setStep(step, 'error');
      updateRound(i, { error: `${step}: ${(e as Error).message}` });
    }
  }

  function startRound(ctx: CtxBody) {
    const index = roundsRef.current.length;
    roundsRef.current = [...roundsRef.current, { index, ctx, steps: idleSteps(), views: {} }];
    setRounds(roundsRef.current);
    setActiveRound(index);
    void runRound(index);
  }

  // ===== processes 3 & 4: [human select]
  function select(round: number, c: Candidate, view: ExecResult) {
    setSelection({ round, candidate: c, specVersions: [c.spec], view });
    setSpecDraft(c.spec);
    setCompilerFeedback(null);
    setAnnotations([]);
    setFeedbackText('');
    setFeedbackIntent(null);
    setFeedbackError('');
  }

  const currentSpec = selection ? selection.specVersions[selection.specVersions.length - 1] : '';
  /** process 3 works from intent_1, process 4 from historical_context_1 */
  const selectionCtx = (): CtxBody =>
    selection && selection.round > 0 ? rounds[selection.round].ctx : { intent: (rounds[0]?.ctx as { intent: string })?.intent ?? intent };

  // ===== processes 3 & 4: [model_2 compose]~ feedback intent
  async function composeFeedback() {
    if (!selection?.view.svg) return;
    setFeedbackBusy(true);
    setFeedbackError('');
    try {
      const png = await annotatedPng(selection.view.svg, annotations);
      const { feedbackIntent } = await api.feedbackIntent(
        selectionCtx(),
        currentSpec,
        { name: 'annotated-view.png', dataUrl: png.dataUrl },
        annotations,
        feedbackText,
        { width: png.width, height: png.height },
      );
      setFeedbackIntent({ composed: feedbackIntent, edited: feedbackIntent });
    } catch (e) {
      setFeedbackError((e as Error).message);
    } finally {
      setFeedbackBusy(false);
    }
  }

  // ===== processes 3 & 4: [tool_3 compose] → historical_context_1, then loop into process 4
  async function revise() {
    if (!selection || !feedbackIntent?.edited.trim()) return;
    const ctx = rounds[0]?.ctx as { intent: string } | undefined;
    try {
      const { history: h } = await api.history({
        history,
        question,
        intent: ctx?.intent ?? intent,
        spec: currentSpec,
        feedbackIntent: feedbackIntent.edited,
      });
      setHistory(h);
      setAnnotations([]);
      setFeedbackText('');
      setFeedbackIntent(null);
      startRound({ history: h });
    } catch (e) {
      setFeedbackError((e as Error).message);
    }
  }

  // ===== process 5: [tool_2 execute] ⇄ [human modify]
  async function compile() {
    if (!selection) return;
    setCompiling(true);
    try {
      const res = await api.execute(specDraft);
      setCompilerFeedback(res);
      if (res.svg) {
        setSelection((s) =>
          s
            ? {
                ...s,
                specVersions: s.specVersions[s.specVersions.length - 1] === specDraft ? s.specVersions : [...s.specVersions, specDraft],
                view: res,
              }
            : s,
        );
        setAnnotations([]);
      }
    } catch (e) {
      setCompilerFeedback({ ok: false, svg: null, errors: [(e as Error).message], warnings: [] });
    } finally {
      setCompiling(false);
    }
  }

  const round = rounds[activeRound];
  const anyRunning = rounds.some((r) => Object.values(r.steps).includes('running'));

  return (
    <div className="app">
      <header>
        <h1>System X</h1>
        <span className="subtitle">Repair a Vega-Lite chart: describe the problem, review candidate fixes, point at what is still wrong.</span>
      </header>
      <main>
        {/* ================= Process 1 ================= */}
        <section className="col problem">
          <h2>
            <span className="num">1</span> Problem
          </h2>
          <label className="field">
            Example
            <select
              onChange={(e) => {
                const ex = EXAMPLES[+e.target.value];
                setQuestion(ex.question);
                setDefectiveSpec(ex.spec);
                setIntent('');
              }}
            >
              {EXAMPLES.map((ex, i) => (
                <option key={i} value={i}>
                  {ex.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Question
            <textarea rows={4} value={question} onChange={(e) => setQuestion(e.target.value)} />
          </label>
          <div className="field">
            Defective spec (Vega-Lite JSON)
            <CodeEditor value={defectiveSpec} onChange={setDefectiveSpec} minHeight={220} label="defective spec" />
          </div>
          <div className="field">
            Screenshots
            <div
              className="dropzone"
              onDragOver={(e) => e.preventDefault()}
              onDrop={async (e) => {
                e.preventDefault();
                const files = [...e.dataTransfer.files].filter((f) => f.type.startsWith('image/'));
                const imgs = await Promise.all(files.map(readFile));
                setImages((prev) => [...prev, ...imgs]);
              }}
              onPaste={async (e) => {
                const files = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/'));
                const imgs = await Promise.all(files.map(readFile));
                setImages((prev) => [...prev, ...imgs]);
              }}
              tabIndex={0}
            >
              <input
                type="file"
                accept="image/*"
                multiple
                onChange={async (e) => {
                  const imgs = await Promise.all([...(e.target.files ?? [])].map(readFile));
                  setImages((prev) => [...prev, ...imgs]);
                  e.target.value = '';
                }}
              />
              <span>or drop / paste images here</span>
            </div>
            {images.length > 0 && (
              <div className="thumbs">
                {images.map((im, i) => (
                  <figure key={i}>
                    <img src={im.dataUrl} alt={im.name} />
                    <button className="x" title="Remove" onClick={() => setImages(images.filter((_, j) => j !== i))}>
                      ×
                    </button>
                  </figure>
                ))}
              </div>
            )}
          </div>
          <button className="primary" disabled={intentBusy || (!question.trim() && !defectiveSpec.trim())} onClick={translate}>
            {intentBusy ? <Spinner text="Translating to intent…" /> : intent ? 'Re-translate intent' : 'Translate to intent'}
          </button>
          <ActorTag>model_1 translate</ActorTag>
          {intentError && <p className="error">{intentError}</p>}
          {(intent || intentBusy) && (
            <label className="field">
              Intent <small>(editable — later steps only see this)</small>
              <textarea rows={9} value={intent} disabled={intentBusy} onChange={(e) => setIntent(e.target.value)} />
            </label>
          )}
          {intent && (
            <button className="primary" disabled={anyRunning || !intent.trim()} onClick={() => startRound({ intent })}>
              {rounds.length ? 'Find fixes again from intent' : 'Find fixes'}
            </button>
          )}
        </section>

        {/* ================= Processes 2 & 4 ================= */}
        <section className="col rounds">
          <h2>
            <span className="num">2</span> Candidate fixes
          </h2>
          {rounds.length === 0 && <p className="empty">Translate the problem into an intent, then press “Find fixes”.</p>}
          {rounds.length > 0 && (
            <div className="tabs">
              {rounds.map((r) => (
                <button key={r.index} className={r.index === activeRound ? 'tab active' : 'tab'} onClick={() => setActiveRound(r.index)}>
                  {'intent' in r.ctx ? `Round ${r.index} · from intent` : `Round ${r.index} · revision`}
                </button>
              ))}
            </div>
          )}
          {round && (
            <div className="round">
              <ol className="steps">
                {STEPS.map((s) => (
                  <li key={s.key} className={`step ${round.steps[s.key]}`}>
                    <span className="dot" /> {s.label} <ActorTag>{s.actor}</ActorTag>
                    {round.steps[s.key] === 'error' && (
                      <button className="link" onClick={() => runRound(round.index, s.key)}>
                        retry
                      </button>
                    )}
                  </li>
                ))}
              </ol>
              {round.error && <p className="error">{round.error}</p>}
              {'history' in round.ctx && (
                <details>
                  <summary>Historical context used for this round</summary>
                  <CodeBlock value={JSON.stringify(round.ctx.history, null, 2)} maxHeight={240} />
                </details>
              )}
              {round.plans && (
                <details open={!round.candidates}>
                  <summary>Plans ({round.plans.length})</summary>
                  <ol className="plans">
                    {round.plans.map((p, i) => (
                      <li key={i}>{p}</li>
                    ))}
                  </ol>
                </details>
              )}
              {round.documents && (
                <details>
                  <summary>Documents ({round.documents.length})</summary>
                  {round.documents.map((d) => {
                    const s = round.summaries?.find((x) => x.docId === d.id);
                    return (
                      <div key={d.id} className="doc">
                        <div className="doc-head">
                          <a href={d.url} target="_blank" rel="noreferrer">
                            {d.title}
                          </a>
                          <span className="score">BM25 {d.score}</span>
                        </div>
                        <div className="doc-plan">matched “{d.plan}”</div>
                        {s ? <p className="summary">{s.summary}</p> : <p className="doc-text">{d.text}</p>}
                      </div>
                    );
                  })}
                </details>
              )}
              {round.summaries && (
                <details>
                  <summary>Summaries ({round.summaries.length})</summary>
                  <ul className="summaries">
                    {round.summaries.map((s) => (
                      <li key={s.docId}>
                        <b>{s.title}:</b> {s.summary}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {round.candidates && (
                <>
                  <h3>Pick the best candidate</h3>
                  <div className="gallery">
                    {round.candidates.map((c, i) => {
                      const v = round.views[c.id];
                      const chosen = selection?.round === round.index && selection.candidate.id === c.id;
                      return (
                        <div key={c.id} className={`card ${chosen ? 'chosen' : ''}`}>
                          <div className="card-head">
                            Candidate {String.fromCharCode(65 + i)}
                            {v && <span className={v.ok ? 'badge ok' : 'badge bad'}>{v.ok ? (v.warnings.length ? `${v.warnings.length} warning(s)` : 'compiles') : 'error'}</span>}
                          </div>
                          <div className="view">
                            {!v && <Spinner text="Rendering…" />}
                            {v?.svg && <div dangerouslySetInnerHTML={{ __html: v.svg }} />}
                            {v && !v.svg && <p className="error">{v.errors.join('\n')}</p>}
                          </div>
                          <p className="rationale">{c.rationale}</p>
                          <details>
                            <summary>Spec</summary>
                            <CodeBlock value={c.spec} maxHeight={260} />
                          </details>
                          <button className={chosen ? 'primary' : ''} disabled={!v?.svg} onClick={() => v && select(round.index, c, v)}>
                            {chosen ? 'Selected' : 'Select'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                  <button className="link" disabled={anyRunning} onClick={() => runRound(round.index, 'specs')}>
                    ↻ Regenerate candidates
                  </button>
                </>
              )}
            </div>
          )}
        </section>

        {/* ================= Processes 3, 4, 5 ================= */}
        <section className="col refine">
          <h2>
            <span className="num">3</span> Refine
          </h2>
          {!selection && <p className="empty">Select a candidate to annotate it, give feedback, or edit its spec.</p>}
          {selection && (
            <>
              <div className="sel-head">
                Selected: round {selection.round}, candidate {String.fromCharCode(65 + (rounds[selection.round].candidates?.findIndex((c) => c.id === selection.candidate.id) ?? 0))}
                {selection.specVersions.length > 1 && <span className="badge">edited ×{selection.specVersions.length - 1}</span>}
              </div>
              <div className="toolbar">
                Draw:
                {(['rect', 'path', 'point'] as Tool[]).map((t) => (
                  <button key={t} className={tool === t ? 'tool active' : 'tool'} onClick={() => setTool(t)}>
                    {t === 'rect' ? '▭ box' : t === 'path' ? '✎ freehand' : '● pin'}
                  </button>
                ))}
                <button className="link" disabled={!annotations.length} onClick={() => setAnnotations(annotations.slice(0, -1))}>
                  undo
                </button>
                <button className="link" disabled={!annotations.length} onClick={() => setAnnotations([])}>
                  clear
                </button>
              </div>
              <div className="annotate-wrap">
                {selection.view.svg && <AnnotationCanvas svg={selection.view.svg} annotations={annotations} onChange={setAnnotations} tool={tool} />}
              </div>
              <label className="field">
                Feedback
                <textarea rows={3} placeholder="What is still wrong or should change?" value={feedbackText} onChange={(e) => setFeedbackText(e.target.value)} />
              </label>
              <button className="primary" disabled={feedbackBusy || (!annotations.length && !feedbackText.trim())} onClick={composeFeedback}>
                {feedbackBusy ? <Spinner text="Composing…" /> : feedbackIntent ? 'Re-compose feedback intent' : 'Compose feedback intent'}
              </button>
              <ActorTag>model_2 compose</ActorTag>
              {feedbackError && <p className="error">{feedbackError}</p>}
              {feedbackIntent && (
                <>
                  <label className="field">
                    Feedback intent <small>(editable)</small>
                    <textarea rows={6} value={feedbackIntent.edited} onChange={(e) => setFeedbackIntent({ ...feedbackIntent, edited: e.target.value })} />
                  </label>
                  {feedbackIntent.edited !== feedbackIntent.composed && (
                    <button className="link" onClick={() => setFeedbackIntent({ ...feedbackIntent, edited: feedbackIntent.composed })}>
                      revert to model version
                    </button>
                  )}
                  <button className="primary" disabled={anyRunning || !feedbackIntent.edited.trim()} onClick={revise}>
                    Revise with this feedback →
                  </button>
                  <ActorTag>tool_3 compose → model_2 …</ActorTag>
                </>
              )}

              {/* process 5 */}
              <h3>Spec editor</h3>
              <CodeEditor value={specDraft} onChange={setSpecDraft} minHeight={240} label="selected spec" />
              <div className="row">
                <button className="primary" disabled={compiling} onClick={compile}>
                  {compiling ? <Spinner text="Compiling…" /> : 'Compile & render'}
                </button>
                <ActorTag>tool_2 execute</ActorTag>
                <button className="link" disabled={specDraft === currentSpec} onClick={() => setSpecDraft(currentSpec)}>
                  discard edits
                </button>
                {selection.specVersions.length > 1 && (
                  <select
                    value=""
                    onChange={(e) => e.target.value !== '' && setSpecDraft(selection.specVersions[+e.target.value])}
                  >
                    <option value="">load version…</option>
                    {selection.specVersions.map((_, i) => (
                      <option key={i} value={i}>
                        v{i + 1}
                        {i === 0 ? ' (as selected)' : ''}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              {compilerFeedback && <CompilerFeedbackView fb={compilerFeedback} />}
            </>
          )}
          {history && (
            <details className="history">
              <summary>Historical context ({history.rounds.length} round(s))</summary>
              <CodeBlock value={JSON.stringify(history, null, 2)} maxHeight={300} />
            </details>
          )}
        </section>
      </main>
    </div>
  );
}

function CompilerFeedbackView({ fb }: { fb: ExecResult }) {
  const size = fb.svg ? svgSize(fb.svg) : null;
  return (
    <div className={`compiler ${fb.ok ? 'ok' : 'bad'}`}>
      <b>{fb.ok ? `✓ Compiled${size ? ` (${size.width}×${size.height})` : ''}` : '✗ Compilation failed'}</b>
      {fb.errors.map((e, i) => (
        <div key={'e' + i} className="err-line">
          error: {e}
        </div>
      ))}
      {fb.warnings.map((w, i) => (
        <div key={'w' + i} className="warn-line">
          warning: {w}
        </div>
      ))}
      {fb.ok && !fb.warnings.length && <div>No warnings.</div>}
    </div>
  );
}

function Spinner({ text }: { text: string }) {
  return (
    <span className="spinner-wrap">
      <span className="spinner" /> {text}
    </span>
  );
}

function ActorTag({ children }: { children: React.ReactNode }) {
  return <span className="actor">{children}</span>;
}
