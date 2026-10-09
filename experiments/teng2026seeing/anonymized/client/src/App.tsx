import { useEffect, useRef, useState } from 'react';
import type { KnowledgeRecord, Modification } from '../../shared/types.ts';
import { api } from './api.ts';
import { Camera } from './Camera.tsx';
import { speakInBrowser, speechRecognitionAvailable, startRecording, type Recording } from './media.ts';
import { AUTO_LAST, HUMAN, STEPS, clearFrom, emptyRound, progressText, type Round } from './pipeline.ts';
import { FrameView, PlanView, StepOutput, VerdictView } from './views.tsx';

type Status = 'idle' | 'running' | 'done' | 'error';
type Archived = { round: Round; at: number };

export function App() {
  const [round, setRound] = useState<Round>(emptyRound());
  const roundRef = useRef(round);
  roundRef.current = round;
  const [status, setStatus] = useState<Status[]>(STEPS.map(() => 'idle'));
  const [errors, setErrors] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  const [carried, setCarried] = useState<Modification | null>(null); // plan carried across the loop
  const [history, setHistory] = useState<Archived[]>([]);
  const [knowledge, setKnowledge] = useState<KnowledgeRecord[]>([]);

  useEffect(() => {
    api.getKnowledge().then(setKnowledge);
  }, []);

  const set = (i: number, s: Status) => setStatus((prev) => prev.map((v, j) => (j === i ? s : j > i && s === 'running' ? 'idle' : v)));

  /** Run steps from..to in order, each from the representations so far. */
  async function runSteps(from: number, to: number, base: Round): Promise<Round | null> {
    let r = clearFrom(base, from);
    setRound(r);
    setBusy(true);
    setErrors({});
    try {
      for (let i = from; i <= to; i++) {
        const step = STEPS[i];
        if (!step.run) continue;
        set(i, 'running');
        try {
          const out = await step.run(r, { progress: progressText(carried) });
          r = { ...r, ...out };
          setRound(r);
          set(i, 'done');
        } catch (e) {
          set(i, 'error');
          setErrors({ [i]: (e as Error).message });
          return null;
        }
      }
      return r;
    } finally {
      setBusy(false);
    }
  }

  async function runPerception() {
    const r = await runSteps(0, AUTO_LAST, roundRef.current);
    if (r?.speech) playSpeech(r);
  }

  function playSpeech(r: Round) {
    if (r.speech?.dataUrl) new Audio(r.speech.dataUrl).play().catch(() => {});
    else if (r.guidance) speakInBrowser(r.guidance);
  }

  /** [human act] submitted -> [model_2 evaluate]~ -> [model_2 modify]~ -> back to the start state. */
  async function submitAttempt(attempt: { frame: string; note: string }) {
    const withAttempt = { ...clearFrom(roundRef.current, HUMAN), attempt };
    set(HUMAN, 'done');
    const r = await runSteps(HUMAN + 1, STEPS.length - 1, withAttempt);
    if (r?.modification) finishRound(r);
  }

  function finishRound(r: Round) {
    // Loop closes: archive this round, carry the updated plan, return to r1 + r2 + r3* + r4*.
    setHistory((h) => [{ round: r, at: Date.now() }, ...h]);
    setCarried(r.modification!);
    setRound(emptyRound());
    setStatus(STEPS.map(() => 'idle'));
  }

  const ready = Boolean(round.frame) && (Boolean(round.utterance) || round.typedUtterance.trim().length > 0);
  const atHuman = Boolean(round.card) && !busy && !round.attempt;
  const lastVerdict = history[0]?.round.verdict;

  return (
    <div className="app">
      <header>
        <h1>System X</h1>
        <span className="sub">camera + voice task guide</span>
        <span className="spacer" />
        <span className="round">Round {history.length + 1}</span>
      </header>

      <main>
        <section className="workspace">
          {carried && (
            <div className={`carried ${carried.finished ? 'finished' : ''}`}>
              <div className="row">
                <b>{carried.finished ? '🎉 Task complete' : 'Continuing task'}</b>
                <span className="spacer" />
                <button onClick={() => setCarried(null)}>{carried.finished ? 'Start a new task' : 'Forget progress'}</button>
              </div>
              {lastVerdict && <VerdictView v={lastVerdict} />}
              <PlanView plan={carried.plan} />
              {!carried.finished && <p className="hint">Capture a new frame and tell the system what you see or ask, to get the next step.</p>}
            </div>
          )}

          {!round.card ? (
            <CapturePanel round={round} setRound={setRound} busy={busy} />
          ) : (
            <ActPanel round={round} busy={busy} active={atHuman} onReplay={() => playSpeech(round)} onSubmit={submitAttempt} />
          )}

          <div className="row actions">
            {!round.card && (
              <button className="primary big" disabled={!ready || busy} onClick={runPerception}>
                {busy ? 'Working…' : '▶ Guide me'}
              </button>
            )}
            {round.card && !busy && (
              <button onClick={() => setRound(clearFrom(round, 0))}>← Back to capture</button>
            )}
            {!ready && !round.card && <small>Capture a frame and record (or type) what you want.</small>}
          </div>
        </section>

        <aside>
          <h2>Process</h2>
          <ol className="timeline">
            {STEPS.map((s, i) => (
              <li key={s.key} className={`step ${status[i]}`}>
                <div className="step-head">
                  <code>[{s.key}]{s.generative ? '~' : ''}</code>
                  <span>{s.title}</span>
                  <span className="spacer" />
                  {status[i] === 'running' && <span className="spinner" />}
                  {s.generative && s.run && status[i] === 'done' && !busy && i <= AUTO_LAST && (
                    <button className="link" onClick={async () => { const r = await runSteps(i, AUTO_LAST, round); if (r) playSpeech(r); }}>
                      ↻ regenerate
                    </button>
                  )}
                  {status[i] === 'error' && !busy && (
                    <button
                      className="link"
                      onClick={() => (i <= AUTO_LAST ? runSteps(i, AUTO_LAST, round) : runSteps(i, STEPS.length - 1, round).then((r) => r?.modification && finishRound(r)))}
                    >
                      retry
                    </button>
                  )}
                </div>
                {errors[i] && <p className="error">{errors[i]}</p>}
                <StepOutput k={s.key} r={round} />
              </li>
            ))}
          </ol>

          <KnowledgeEditor records={knowledge} onSave={async (r) => setKnowledge(await api.putKnowledge(r))} />

          {history.length > 0 && (
            <details className="history">
              <summary>Earlier rounds ({history.length})</summary>
              {history.map((h, i) => (
                <div key={h.at} className="history-item">
                  <b>Round {history.length - i}</b> — {h.round.transcript || <em>no speech</em>}
                  <div className="row">
                    {h.round.frame && <img className="thumb small" src={h.round.frame} alt="" />}
                    {h.round.card && <img className="thumb small" src={h.round.card} alt="" />}
                    {h.round.attempt && <img className="thumb small" src={h.round.attempt.frame} alt="" />}
                  </div>
                  {h.round.verdict && <VerdictView v={h.round.verdict} />}
                </div>
              ))}
            </details>
          )}
        </aside>
      </main>
    </div>
  );
}

/** Start state: r1 frame + r2 utterance + r3* points (+ r4* in the side panel). */
function CapturePanel({ round, setRound, busy }: { round: Round; setRound: (r: Round) => void; busy: boolean }) {
  const [stop, setStop] = useState<null | (() => Promise<Recording>)>(null);
  const [live, setLive] = useState('');
  const [micError, setMicError] = useState<string | null>(null);

  async function toggleRecording() {
    if (stop) {
      const rec = await stop();
      setStop(null);
      setRound({ ...clearFrom(round, 0), utterance: rec });
    } else {
      setMicError(null);
      setLive('');
      try {
        setStop(() => null);
        const s = await startRecording(setLive);
        setStop(() => s);
      } catch (e) {
        setStop(null);
        setMicError(`Microphone unavailable: ${(e as Error).message}. Type your request instead.`);
      }
    }
  }

  return (
    <div className="capture">
      <div className="capture-media">
        <h3>1 · Show it <small>(r1 frame)</small></h3>
        {round.frame ? (
          <>
            <FrameView
              frame={round.frame}
              points={round.points}
              objects={round.objects}
              referent={round.referent}
              onPoint={busy ? undefined : (p) => setRound({ ...clearFrom(round, 0), points: [...round.points, p] })}
            />
            <div className="row">
              <small>Click on the frame to point at things (r3). {round.points.length} point(s).</small>
              <span className="spacer" />
              {round.points.length > 0 && <button onClick={() => setRound({ ...clearFrom(round, 0), points: [] })}>Clear points</button>}
              <button onClick={() => setRound({ ...clearFrom(round, 0), frame: null, points: [] })}>Retake</button>
            </div>
          </>
        ) : (
          <Camera onCapture={(frame) => setRound({ ...clearFrom(round, 0), frame, points: [] })} />
        )}
      </div>

      <div className="capture-voice">
        <h3>2 · Say it <small>(r2 audio)</small></h3>
        <button className={stop ? 'recording' : ''} disabled={busy} onClick={toggleRecording}>
          {stop ? '■ Stop recording' : round.utterance ? '🎙 Re-record' : '🎙 Record'}
        </button>
        {stop && <p className="live">{live || 'Listening…'}</p>}
        {round.utterance && !stop && (
          <div>
            <audio controls src={round.utterance.url} />
            <small>
              {(round.utterance.durationMs / 1000).toFixed(1)} s recorded
              {round.utterance.recognized ? ' · speech recognised' : speechRecognitionAvailable() ? ' · no speech recognised' : ' · this browser has no speech recogniser'}
            </small>
          </div>
        )}
        {micError && <p className="error">{micError}</p>}
        {(!round.utterance || !round.utterance.recognized) && (
          <textarea
            placeholder="…or type what you would say, e.g. “How do I descale this?”"
            value={round.typedUtterance}
            onChange={(e) => setRound({ ...clearFrom(round, 0), typedUtterance: e.target.value })}
            rows={3}
          />
        )}
      </div>
    </div>
  );
}

/** State after tool_4: r11 plan + r14 speech + r15 card — the human acts and records r16. */
function ActPanel({
  round,
  busy,
  active,
  onReplay,
  onSubmit,
}: {
  round: Round;
  busy: boolean;
  active: boolean;
  onReplay: () => void;
  onSubmit: (a: { frame: string; note: string }) => void;
}) {
  const [frame, setFrame] = useState<string | null>(null);
  const [note, setNote] = useState('');

  return (
    <div className="act">
      <div className="act-instruction">
        <img src={round.card} alt="instruction card (r15)" />
        <div className="row">
          <button onClick={onReplay}>🔊 Play again</button>
          {round.speech?.dataUrl && <audio controls src={round.speech.dataUrl} />}
        </div>
        {round.plan && <PlanView plan={round.plan} current={round.currentStep?.stepId} />}
      </div>

      <div className="act-attempt">
        <h3>3 · Do it, then show the result <small>(r16)</small></h3>
        {round.attempt ? (
          <>
            <img className="thumb" src={round.attempt.frame} alt="attempt" />
            {busy ? <p className="hint">Checking your attempt…</p> : round.verdict && <VerdictView v={round.verdict} />}
          </>
        ) : frame ? (
          <>
            <img className="thumb" src={frame} alt="attempt" />
            <button onClick={() => setFrame(null)}>Retake</button>
          </>
        ) : (
          <Camera label="Capture result" onCapture={setFrame} />
        )}
        {!round.attempt && (
          <>
            <textarea rows={2} placeholder="Optional note: what you did or noticed" value={note} onChange={(e) => setNote(e.target.value)} />
            <button className="primary" disabled={!active || !frame} onClick={() => frame && onSubmit({ frame, note })}>
              ✓ I did it — check
            </button>
          </>
        )}
      </div>
    </div>
  );
}

/** r4* — the knowledge base, editable as JSON. */
function KnowledgeEditor({ records, onSave }: { records: KnowledgeRecord[]; onSave: (r: unknown) => Promise<void> }) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => setText(JSON.stringify(records, null, 2)), [records]);
  return (
    <details className="kb" open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary>Knowledge base (r4) — {records.length} records</summary>
      <ul className="kb-list">
        {records.map((r) => (
          <li key={r.id}>
            <span className={`kind ${r.kind}`}>{r.kind}</span> {r.title}
          </li>
        ))}
      </ul>
      <textarea className="code" rows={14} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} />
      <div className="row">
        <button
          onClick={async () => {
            setError(null);
            try {
              await onSave(JSON.parse(text));
            } catch (e) {
              setError((e as Error).message);
            }
          }}
        >
          Save knowledge
        </button>
        {error && <span className="error">{error}</span>}
      </div>
    </details>
  );
}
