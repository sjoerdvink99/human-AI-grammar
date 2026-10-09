import { useRef, useState } from 'react';
import type { Annotation, Candidate, Doc, GenerationContext, HistoricalContext, Plan, UploadedImage } from '../../shared/types.ts';
import * as api from './api.ts';
import { ChartView } from './components/ChartView.tsx';
import { AnnotationCanvas } from './components/AnnotationCanvas.tsx';
import { SpecEditor } from './components/SpecEditor.tsx';
import { EXAMPLE } from './example.ts';

type Step = 'plans' | 'retrieve' | 'summaries' | 'specs' | 'done' | 'error';
/** One debugging round: process 2 (index 0) or one iteration of process 4 (index ≥ 1). */
interface Round {
  index: number;
  context: GenerationContext;
  plans?: Plan[];
  documents?: Doc[][];
  summaries?: string[];
  candidates?: Candidate[];
  step: Step;
  failedStep?: Step;
  error?: string;
}
/** selected_spec / revised_spec (+ the view is re-rendered from it) */
interface Selection { roundIndex: number; candidateId: string; spec: string; edited: boolean }

const STEP_LABELS: [Step, string][] = [
  ['plans', 'Proposing 3 debugging plans'],
  ['retrieve', 'Retrieving 5 documents per plan'],
  ['summaries', 'Summarizing retrieved knowledge'],
  ['specs', 'Generating & compiling candidate specs'],
];

export default function App() {
  // ---- process 1 state ----
  const [question, setQuestion] = useState('');
  const [defectiveSpec, setDefectiveSpec] = useState('');
  const [images, setImages] = useState<UploadedImage[]>([]);
  const [intent, setIntent] = useState('');
  const [intentGenerated, setIntentGenerated] = useState('');
  const [intentBusy, setIntentBusy] = useState(false);
  const [intentError, setIntentError] = useState('');
  const [intentConfirmed, setIntentConfirmed] = useState(false);

  // ---- process 2 / 4 state ----
  const [rounds, setRounds] = useState<Round[]>([]);
  const [activeRound, setActiveRound] = useState(0);
  const [historicalContext, setHistoricalContext] = useState<HistoricalContext | null>(null);

  // ---- process 3 / 4 state ----
  const [selected, setSelected] = useState<Selection | null>(null);
  const [annotation, setAnnotation] = useState<Annotation | null>(null);
  const [feedbackText, setFeedbackText] = useState('');
  const [feedbackDraft, setFeedbackDraft] = useState(''); // feedback_intent_1 / _3 (model output)
  const [feedbackIntent, setFeedbackIntent] = useState(''); // feedback_intent_2 / _4 (after human modify)
  const [feedbackBusy, setFeedbackBusy] = useState(false);
  const [feedbackError, setFeedbackError] = useState('');

  // ---- process 5 ----
  const [editorOpen, setEditorOpen] = useState(false);

  const fileRef = useRef<HTMLInputElement>(null);
  const roundsRef = useRef<Round[]>([]);
  const patchRound = (index: number, patch: Partial<Round>) => {
    roundsRef.current = roundsRef.current.map((r) => (r.index === index ? { ...r, ...patch } : r));
    setRounds(roundsRef.current);
  };
  const busy = intentBusy || rounds.some((r) => r.step !== 'done' && r.step !== 'error');

  // ================= process 1: Multimodal Clarification =================
  async function onUpload(files: FileList | null) {
    if (!files?.length) return;
    try { setImages([...images, ...(await api.uploadImages(Array.from(files)))]); } catch (e) { setIntentError((e as Error).message); }
  }

  async function clarify() { // [model_1 translate]~
    setIntentBusy(true); setIntentError('');
    try {
      const text = await api.translate(question, defectiveSpec, images.map((i) => i.id));
      setIntent(text); setIntentGenerated(text); setIntentConfirmed(false);
    } catch (e) { setIntentError((e as Error).message); }
    setIntentBusy(false);
  }

  // ================= processes 2 & 4: retrieval-augmented generation pipeline =================
  async function runRound(context: GenerationContext) {
    const index = roundsRef.current.length;
    roundsRef.current = [...roundsRef.current, { index, context, step: 'plans' }];
    setRounds(roundsRef.current);
    setActiveRound(index);
    await continueRound(index, 'plans');
  }

  async function continueRound(index: number, from: Step) {
    const r = () => roundsRef.current[index];
    const order: Step[] = ['plans', 'retrieve', 'summaries', 'specs'];
    let current: Step = from;
    try {
      for (const step of order.slice(order.indexOf(from))) {
        current = step;
        patchRound(index, { step, error: undefined, failedStep: undefined });
        const { context } = r();
        if (step === 'plans') patchRound(index, { plans: await api.generatePlans(context) });                          // [model_2 generate]~
        if (step === 'retrieve') patchRound(index, { documents: await api.retrieve(context, r().plans!) });               // [tool_1 match]
        if (step === 'summaries') patchRound(index, { summaries: await api.summarize(context, r().plans!, r().documents!) }); // [model_2 compose]~
        if (step === 'specs') patchRound(index, { candidates: await api.generateSpecs(context, r().plans!, r().documents!, r().summaries!) }); // [model_2 generate]~
      }
      patchRound(index, { step: 'done' }); // [tool_2 execute] happens as the gallery renders
    } catch (e) {
      patchRound(index, { step: 'error', failedStep: current, error: (e as Error).message });
    }
  }

  function confirmIntent() {
    setIntentConfirmed(true);
    runRound({ kind: 'intent', intent, defectiveSpec });
  }

  // ================= processes 3 & 4: Hybrid Feedback =================
  function select(round: Round, c: Candidate) { // [human select]
    setSelected({ roundIndex: round.index, candidateId: c.id, spec: c.spec, edited: false });
    setAnnotation(null); setFeedbackText(''); setFeedbackDraft(''); setFeedbackIntent(''); setFeedbackError('');
  }

  const feedbackContext = (): GenerationContext =>
    historicalContext ? { kind: 'history', history: historicalContext } : { kind: 'intent', intent, defectiveSpec };

  async function compose() { // [model_2 compose]~
    if (!selected) return;
    setFeedbackBusy(true); setFeedbackError('');
    try {
      const out = await api.composeFeedback(feedbackContext(), selected.spec, annotation, feedbackText);
      setFeedbackDraft(out); setFeedbackIntent(out);
    } catch (e) { setFeedbackError((e as Error).message); }
    setFeedbackBusy(false);
  }

  async function confirmFeedback() { // [tool_3 compose] -> historical_context, then process 4 starts a new round
    if (!selected) return;
    const round = roundsRef.current[selected.roundIndex];
    setFeedbackBusy(true); setFeedbackError('');
    try {
      const h = await api.composeContext({
        question, defectiveSpec, intent, previous: historicalContext,
        plans: round.plans ?? [], summaries: round.summaries ?? [], selectedSpec: selected.spec, feedbackIntent,
      });
      setHistoricalContext(h);
      setSelected(null); setAnnotation(null); setFeedbackText(''); setFeedbackDraft(''); setFeedbackIntent('');
      setFeedbackBusy(false);
      await runRound({ kind: 'history', history: h });
    } catch (e) { setFeedbackError((e as Error).message); setFeedbackBusy(false); }
  }

  function reset() {
    if (!confirm('Start a new debugging session? All rounds will be cleared.')) return;
    roundsRef.current = []; setRounds([]); setHistoricalContext(null); setSelected(null);
    setIntent(''); setIntentGenerated(''); setIntentConfirmed(false); setQuestion(''); setDefectiveSpec(''); setImages([]);
  }

  const round = rounds[activeRound];
  const specValid = (() => { try { JSON.parse(defectiveSpec); return true; } catch { return false; } })();
  const selectedCandidate = selected ? rounds[selected.roundIndex]?.candidates?.find((c) => c.id === selected.candidateId) : undefined;

  return (
    <div className="app">
      <header className="topbar">
        <h1>System X <span>Vega-Lite visualization debugger</span></h1>
        <div className="row">
          {historicalContext && <span className="pill">Context: {historicalContext.rounds.length} feedback round(s)</span>}
          <button onClick={reset} disabled={busy}>New session</button>
        </div>
      </header>

      <main className={`columns ${selected ? 'with-feedback' : ''}`}>
        {/* ---------- Column 1: process 1 ---------- */}
        <section className="col input-col">
          <h2>1 · Describe the problem</h2>
          <label>Debugging question</label>
          <textarea rows={3} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="What is wrong with your chart, and what do you want?" disabled={intentConfirmed} />
          <label>Defective Vega-Lite spec</label>
          <textarea className="code" rows={10} value={defectiveSpec} onChange={(e) => setDefectiveSpec(e.target.value)} placeholder='{"$schema": "https://vega.github.io/schema/vega-lite/v5.json", ...}' disabled={intentConfirmed} spellCheck={false} />
          {defectiveSpec && !specValid && <div className="chart-error">Spec is not valid JSON.</div>}
          {defectiveSpec && specValid && <details><summary>Current rendering</summary><ChartView spec={defectiveSpec} className="small-chart" /></details>}
          <label>Screenshots or sketches</label>
          <div className="thumbs">
            {images.map((im) => (
              <figure key={im.id}><img src={im.url} alt={im.name} />
                {!intentConfirmed && <button className="x" onClick={() => setImages(images.filter((i) => i.id !== im.id))}>×</button>}
              </figure>
            ))}
            {!intentConfirmed && <button className="add-img" onClick={() => fileRef.current?.click()}>+ Add image</button>}
            <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { onUpload(e.target.files); e.target.value = ''; }} />
          </div>
          <div className="row">
            {!question && !defectiveSpec && <button onClick={() => { setQuestion(EXAMPLE.question); setDefectiveSpec(EXAMPLE.spec); }}>Load example</button>}
            <button className="primary" disabled={!question.trim() || intentBusy || intentConfirmed} onClick={clarify}>
              {intentBusy ? 'Clarifying…' : intent ? 'Regenerate description' : 'Clarify intent'}
            </button>
          </div>
          {intentError && <div className="chart-error">{intentError}</div>}

          {(intent || intentBusy) && (
            <div className="card intent-card">
              <h3>Intended result <span className="muted small">(model_1 · edit if needed)</span></h3>
              {intentBusy ? <div className="spinner">Interpreting question, spec and images…</div> : (
                <>
                  <HighlightedIntent text={intent} />
                  <textarea rows={6} value={intent} onChange={(e) => setIntent(e.target.value)} disabled={intentConfirmed} />
                  {intent !== intentGenerated && !intentConfirmed && <div className="muted small">Edited by you · <a onClick={() => setIntent(intentGenerated)}>restore model version</a></div>}
                  {!intentConfirmed
                    ? <button className="primary wide" disabled={!intent.trim() || busy} onClick={confirmIntent}>Confirm intent & generate solutions</button>
                    : <div className="muted small">✓ Intent confirmed — used for round 1{historicalContext ? ' and carried in the historical context' : ''}.</div>}
                </>
              )}
            </div>
          )}
        </section>

        {/* ---------- Column 2: processes 2 & 4 ---------- */}
        <section className="col rounds-col">
          <h2>2 · Candidate solutions</h2>
          {rounds.length === 0 && <div className="empty">Confirm the intended result to generate grounded candidate solutions.</div>}
          {rounds.length > 0 && (
            <div className="tabs round-tabs">
              {rounds.map((r) => (
                <button key={r.index} className={r.index === activeRound ? 'on' : ''} onClick={() => setActiveRound(r.index)}>
                  Round {r.index + 1}{r.index === 0 ? ' · initial' : ' · revised'}{r.step !== 'done' && r.step !== 'error' ? ' ⏳' : ''}
                </button>
              ))}
            </div>
          )}
          {round && (
            <>
              <Progress round={round} onRetry={() => continueRound(round.index, round.failedStep ?? 'plans')} />
              {round.context.kind === 'history' && (
                <div className="muted small">Based on feedback: “{round.context.history.rounds.at(-1)?.feedbackIntent}”</div>
              )}
              {round.plans && <Knowledge round={round} />}
              {round.candidates && (
                <div className="gallery">
                  {round.candidates.map((c) => (
                    <div key={c.id} className={`candidate ${selected?.candidateId === c.id ? 'selected' : ''}`} onClick={() => select(round, c)}>
                      <div className="cand-head">
                        <b>{round.plans?.[c.planIndex]?.title ?? `Candidate ${c.planIndex + 1}`}</b>
                        {!c.valid && <span className="badge bad">compile errors</span>}
                      </div>
                      <ChartView spec={c.spec} />
                      <p className="small">{c.explanation}</p>
                      {!c.valid && <ul className="logs">{c.errors.map((e, i) => <li key={i} className="log-error">{e}</li>)}</ul>}
                      <div className="row">
                        <button className={selected?.candidateId === c.id ? 'primary' : ''}>{selected?.candidateId === c.id ? 'Selected' : 'Select'}</button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </section>

        {/* ---------- Column 3: processes 3 / 4 feedback, entry to process 5 ---------- */}
        {selected && (
          <section className="col feedback-col">
            <div className="row spread">
              <h2>3 · Refine the selected solution</h2>
              <button onClick={() => setSelected(null)}>×</button>
            </div>
            <div className="muted small">
              Round {selected.roundIndex + 1} · {rounds[selected.roundIndex]?.plans?.[selectedCandidate?.planIndex ?? 0]?.title}
              {selected.edited && <span className="badge">edited by hand</span>}
            </div>
            <div className="row">
              <button onClick={() => setEditorOpen(true)}>⌨ Open in editor</button>
              <button onClick={() => navigator.clipboard?.writeText(selected.spec)}>Copy spec</button>
            </div>
            <label>Sketch on the chart</label>
            <AnnotationCanvas spec={selected.spec} value={annotation} onChange={setAnnotation} />
            <label>Written feedback</label>
            <textarea rows={3} value={feedbackText} onChange={(e) => setFeedbackText(e.target.value)} placeholder="e.g. the circled bars should be grouped side by side, not stacked" />
            <button className="primary" disabled={feedbackBusy || busy || (!feedbackText.trim() && !annotation?.shapes.length)} onClick={compose}>
              {feedbackBusy && !feedbackDraft ? 'Composing…' : feedbackDraft ? 'Recompose feedback instruction' : 'Compose feedback instruction'}
            </button>
            {feedbackError && <div className="chart-error">{feedbackError}</div>}
            {feedbackDraft && (
              <div className="card">
                <h3>Feedback instruction <span className="muted small">(review & edit before the next round)</span></h3>
                <textarea rows={6} value={feedbackIntent} onChange={(e) => setFeedbackIntent(e.target.value)} />
                {feedbackIntent !== feedbackDraft && <div className="muted small">Edited by you · <a onClick={() => setFeedbackIntent(feedbackDraft)}>restore model version</a></div>}
                <button className="primary wide" disabled={!feedbackIntent.trim() || feedbackBusy || busy} onClick={confirmFeedback}>
                  Confirm feedback & debug again
                </button>
              </div>
            )}
          </section>
        )}
      </main>

      {editorOpen && selected && (
        <SpecEditor
          initial={selected.spec}
          title={`Round ${selected.roundIndex + 1}`}
          onClose={() => setEditorOpen(false)}
          onApply={(spec) => { setSelected({ ...selected, spec, edited: true }); setAnnotation(null); setEditorOpen(false); }}
        />
      )}
    </div>
  );
}

function HighlightedIntent({ text }: { text: string }) {
  const parts = text.split(/(\[from image:[^\]]*\])/g);
  if (parts.length === 1) return null;
  return (
    <p className="intent-preview">
      {parts.map((p, i) => p.startsWith('[from image:')
        ? <mark key={i} title="Interpreted from your image">{p.slice(12, -1).trim()}</mark>
        : <span key={i}>{p}</span>)}
    </p>
  );
}

function Progress({ round, onRetry }: { round: Round; onRetry: () => void }) {
  if (round.step === 'done') return null;
  const order = STEP_LABELS.map(([s]) => s);
  const at = round.step === 'error' ? order.indexOf(round.failedStep ?? 'plans') : order.indexOf(round.step);
  return (
    <div className="progress card">
      {STEP_LABELS.map(([s, label], i) => (
        <div key={s} className={`pstep ${i < at ? 'done' : i === at ? (round.step === 'error' ? 'err' : 'active') : ''}`}>
          <span className="dot" />{label}
        </div>
      ))}
      {round.step === 'error' && <div className="chart-error">{round.error} <button onClick={onRetry}>Retry step</button></div>}
    </div>
  );
}

function Knowledge({ round }: { round: Round }) {
  return (
    <details className="card knowledge" open={round.step !== 'done'}>
      <summary>Debugging plans & retrieved knowledge</summary>
      <div className="plans">
        {round.plans!.map((p, i) => (
          <div key={i} className="plan">
            <h4>Plan {i + 1}: {p.title}</h4>
            <p className="small">{p.approach}</p>
            {round.summaries?.[i] && <p className="summary small"><b>Learned:</b> {round.summaries[i]}</p>}
            {round.documents?.[i] && (
              <details>
                <summary className="small">{round.documents[i].length} retrieved documents</summary>
                <ul className="docs">
                  {round.documents[i].map((d) => (
                    <li key={d.id}>
                      <span className={`src src-${d.source}`}>{{ 'vega-lite-docs': 'Docs', 'github-issue': 'GitHub', stackoverflow: 'SO' }[d.source]}</span>
                      <details><summary>{d.title} <span className="muted">({d.score})</span></summary><p className="small">{d.text}</p></details>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        ))}
      </div>
    </details>
  );
}
