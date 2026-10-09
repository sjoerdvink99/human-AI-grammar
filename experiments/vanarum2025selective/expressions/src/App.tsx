import { useEffect, useRef, useState } from "react";
import { api } from "./api.ts";
import {
  agreedFrom,
  currentStep,
  emptySession,
  followupCount,
  followupLoopDone,
  MAX_FOLLOWUPS,
  STEPS,
  type Session,
} from "./flow.ts";
import { DEFAULT_ADVISOR_PROMPT, type ActivityOption, type ContextEntry } from "../shared/types.ts";

const STORAGE_KEY = "system-x-session";

function loadSession(): Session {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw) as Session;
  } catch {
    /* ignore */
  }
  return emptySession();
}

interface ErrorState {
  message: string;
  retry: () => void;
}

export default function App() {
  const [s, setS] = useState<Session>(loadSession);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<ErrorState | null>(null);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  }, [s]);

  /** Wrap a generative (~) step: loading state, error with retry. */
  async function gen<T>(label: string, fn: () => Promise<T>, retry: () => void): Promise<T | undefined> {
    setBusy(label);
    setError(null);
    try {
      return await fn();
    } catch (e) {
      setError({ message: e instanceof Error ? e.message : String(e), retry });
      return undefined;
    } finally {
      setBusy(null);
    }
  }

  // 1. [model generate]~ advisor_prompt -> intake_question
  async function generateIntake(base: Session) {
    const r = await gen("Advisor is preparing a question…", () => api.intakeQuestion(base.advisor_prompt), () => generateIntake(base));
    if (r) setS({ ...emptySession(base.advisor_prompt), intake_question: r.question });
  }

  // 2. [human specify] -> activity_context
  function answerIntake(answer: string) {
    const entry: ContextEntry = { kind: "intake", question: s.intake_question!, answer };
    const next = { ...s, activity_context: [entry] };
    setS(next);
    askFollowup(next);
  }

  // 3. [model generate]~ activity_context -> followup_question (loop check in code)
  async function askFollowup(base: Session) {
    if (followupLoopDone(false, followupCount(base))) return finishInterview(base);
    const r = await gen("Advisor is reviewing what you said…", () => api.followupQuestion({ entries: base.activity_context }), () => askFollowup(base));
    if (!r) return;
    if (followupLoopDone(r.sufficient || !r.question.trim(), followupCount(base))) return finishInterview(base);
    setS({ ...base, followup_question: r.question });
  }

  // 4. [human specify] -> activity_context (loops back to 3)
  function answerFollowup(answer: string) {
    const entry: ContextEntry = { kind: "followup", question: s.followup_question!, answer };
    const next = { ...s, activity_context: [...s.activity_context, entry], followup_question: undefined };
    setS(next);
    askFollowup(next);
  }

  function finishInterview(base: Session) {
    const next = { ...base, followup_question: undefined, followups_done: true };
    setS(next);
    composeSummary(next);
  }

  // 5. [model compose]~ activity_context -> activity_summary
  async function composeSummary(base: Session) {
    const r = await gen("Summarising your situation…", () => api.activitySummary({ entries: base.activity_context }), () => composeSummary(base));
    if (!r) return;
    const next: Session = { ...base, activity_summary: r.summary, activity_options: undefined, preferred_option: undefined, preference_reason: undefined, rounds: [], agreed_option: undefined, final_decision: undefined };
    setS(next);
    generateOptions(next);
  }

  // 6. [model generate]~ activity_summary -> activity_options*
  async function generateOptions(base: Session) {
    const r = await gen("Generating activity options…", () => api.activityOptions(base.activity_summary!), () => generateOptions(base));
    if (r) setS({ ...base, activity_options: r.options, preferred_option: undefined, preference_reason: undefined, rounds: [], agreed_option: undefined, final_decision: undefined });
  }

  // 7. [human select] -> preferred_option
  function prefer(o: ActivityOption) {
    if (s.rounds.length && !confirm("Choosing a different option restarts the negotiation. Continue?")) return;
    setS({ ...s, preferred_option: { id: o.id, title: o.title, description: o.description }, preference_reason: undefined, rounds: [], agreed_option: undefined, final_decision: undefined });
  }

  // 8. [human specify] -> preference_reason, then 9. [model generate]~ -> counterproposal
  function submitReason(reason: string) {
    const next = { ...s, preference_reason: reason, rounds: [], agreed_option: undefined, final_decision: undefined };
    setS(next);
    generateCounterproposal(next);
  }

  async function generateCounterproposal(base: Session) {
    const r = await gen("Advisor is considering your choice…", () => api.counterproposal(base.preferred_option!, base.preference_reason!), () => generateCounterproposal(base));
    if (r) setS({ ...base, rounds: [{ counterproposal: r }] });
  }

  // 10. [human specify] -> negotiation_response, then 11. [model modify]~ -> counterproposal (loop)
  function respond(text: string) {
    const rounds = s.rounds.map((r, i) => (i === s.rounds.length - 1 ? { ...r, negotiation_response: text } : r));
    const next = { ...s, rounds };
    setS(next);
    modifyCounterproposal(next);
  }

  async function modifyCounterproposal(base: Session) {
    const last = base.rounds[base.rounds.length - 1];
    const r = await gen("Advisor is revising the proposal…", () => api.modifyCounterproposal(last.counterproposal, last.negotiation_response!), () => modifyCounterproposal(base));
    if (r) setS({ ...base, rounds: [...base.rounds, { counterproposal: r }] });
  }

  function regenerateLastRound() {
    const base = { ...s, rounds: s.rounds.slice(0, -1) };
    if (!base.rounds.length) return generateCounterproposal(base);
    modifyCounterproposal(base);
  }

  // 12. [human select] -> agreed_option, then 13. [model compose]~ -> final_decision
  function agree(choice: { round: number } | "preferred") {
    const next = { ...s, agreed_option: agreedFrom(s, choice), final_decision: undefined };
    setS(next);
    composeFinal(next);
  }

  async function composeFinal(base: Session) {
    const r = await gen("Writing up the final decision…", () => api.finalDecision(base.agreed_option!), () => composeFinal(base));
    if (r) setS({ ...base, final_decision: r });
  }

  const step = currentStep(s);
  const started = !!s.intake_question;
  const lastRound = s.rounds[s.rounds.length - 1];
  const awaitingResponse = !!lastRound && !lastRound.negotiation_response && !s.agreed_option;

  return (
    <div className="layout">
      <aside className="rail">
        <h1>System X</h1>
        <p className="muted">Activity advisor</p>
        <ol className="steps">
          {STEPS.map((label, i) => (
            <li key={i} className={i < step ? "done" : i === step ? "active" : "todo"}>{label}</li>
          ))}
        </ol>
        <button className="ghost" onClick={() => { setS(emptySession(s.advisor_prompt)); setError(null); }} disabled={!!busy}>
          Start over
        </button>
      </aside>

      <main>
        {/* advisor_prompt */}
        <section className="card">
          <h2>Advisor setup <span className="tag">advisor_prompt</span></h2>
          <AdvisorPromptEditor
            value={s.advisor_prompt}
            locked={started}
            onChange={(v) => setS({ ...s, advisor_prompt: v })}
          />
          {!started && (
            <button disabled={!!busy || s.advisor_prompt.trim().length < 10} onClick={() => generateIntake(s)}>
              Start conversation
            </button>
          )}
        </section>

        {/* Interview: intake_question, activity_context, followup_question */}
        {started && (
          <section className="card">
            <h2>Interview <span className="tag">activity_context</span></h2>
            <div className="chat">
              {s.activity_context.map((e, i) => (
                <div key={i}>
                  <div className="bubble advisor">{e.question}</div>
                  <div className="bubble user">{e.answer}</div>
                </div>
              ))}
              {s.activity_context.length === 0 && (
                <>
                  <div className="bubble advisor">
                    {s.intake_question} <span className="tag">intake_question</span>
                  </div>
                  <AnswerBox disabled={!!busy} placeholder="Tell the advisor what you'd like to do…" onSubmit={answerIntake}
                    extra={<button className="ghost" disabled={!!busy} onClick={() => generateIntake(s)}>Regenerate question</button>} />
                </>
              )}
              {s.followup_question && (
                <>
                  <div className="bubble advisor">
                    {s.followup_question} <span className="tag">followup_question {followupCount(s) + 1}/{MAX_FOLLOWUPS}</span>
                  </div>
                  <AnswerBox
                    disabled={!!busy}
                    placeholder="Your answer…"
                    onSubmit={answerFollowup}
                    extra={
                      <>
                        <button className="ghost" disabled={!!busy} onClick={() => askFollowup({ ...s, followup_question: undefined })}>Ask something else</button>
                        <button className="ghost" disabled={!!busy} onClick={() => finishInterview(s)}>Enough — summarise</button>
                      </>
                    }
                  />
                </>
              )}
            </div>
          </section>
        )}

        {/* activity_summary + activity_options* -> preferred_option + preference_reason */}
        {s.activity_summary && (
          <section className="card">
            <h2>Summary <span className="tag">activity_summary</span></h2>
            <p className="prose">{s.activity_summary}</p>
            <button className="ghost" disabled={!!busy} onClick={() => composeSummary(s)}>Regenerate summary</button>
          </section>
        )}

        {s.activity_options && (
          <section className="card">
            <h2>Options <span className="tag">activity_options*</span></h2>
            <p className="muted">Pick the option you prefer, then tell the advisor why.</p>
            <div className="grid">
              {s.activity_options.map((o) => {
                const chosen = s.preferred_option?.id === o.id;
                return (
                  <div key={o.id} className={`option ${chosen ? "chosen" : ""}`}>
                    <h3>{o.title}</h3>
                    <p>{o.description}</p>
                    <button disabled={!!busy || chosen || !!s.agreed_option} onClick={() => prefer(o)}>
                      {chosen ? "Preferred ✓" : "Prefer this"}
                    </button>
                  </div>
                );
              })}
            </div>
            <button className="ghost" disabled={!!busy} onClick={() => generateOptions(s)}>Regenerate options</button>

            {s.preferred_option && (
              <div className="reason">
                <h3>Why do you prefer “{s.preferred_option.title}”? <span className="tag">preference_reason</span></h3>
                {s.preference_reason ? (
                  <p className="quote">{s.preference_reason}</p>
                ) : (
                  <AnswerBox disabled={!!busy} placeholder="e.g. I like being outdoors and it fits my evenings…" submitLabel="Send to advisor" onSubmit={submitReason} />
                )}
              </div>
            )}
          </section>
        )}

        {/* Negotiation: counterproposal versions + negotiation_response, loop, agreed_option */}
        {s.rounds.length > 0 && (
          <section className="card">
            <h2>Negotiation <span className="tag">counterproposal</span></h2>
            <div className="mine">
              <strong>Your preference:</strong> {s.preferred_option!.title}
              {!s.agreed_option && (
                <button className="ghost small" disabled={!!busy} onClick={() => agree("preferred")}>Agree on my own preference</button>
              )}
              {s.agreed_option?.source === "preferred_option" && <span className="agreed">Agreed ✓</span>}
            </div>
            {s.rounds.map((r, i) => {
              const round = i + 1;
              const isLast = i === s.rounds.length - 1;
              const isAgreed = s.agreed_option?.source === "counterproposal" && s.agreed_option.round === round;
              return (
                <div key={i} className={`round ${isLast ? "latest" : "earlier"}`}>
                  <div className="bubble advisor">
                    <div className="round-label">Advisor — round {round}{isLast ? " (current)" : ""}</div>
                    <p><strong>{r.counterproposal.proposal}</strong></p>
                    <p className="muted">{r.counterproposal.justification}</p>
                    <div className="row">
                      {!s.agreed_option && (
                        <button className="small" disabled={!!busy} onClick={() => agree({ round })}>Agree on this</button>
                      )}
                      {isAgreed && <span className="agreed">Agreed ✓</span>}
                      {isLast && awaitingResponse && (
                        <button className="ghost small" disabled={!!busy} onClick={regenerateLastRound}>Regenerate</button>
                      )}
                    </div>
                  </div>
                  {r.negotiation_response && <div className="bubble user">{r.negotiation_response}</div>}
                </div>
              );
            })}
            {awaitingResponse && (
              <div>
                <h3>Your response <span className="tag">negotiation_response</span></h3>
                <AnswerBox disabled={!!busy} placeholder="Push back, accept parts, or suggest a change…" submitLabel="Reply to advisor" onSubmit={respond} />
              </div>
            )}
          </section>
        )}

        {/* final_decision */}
        {s.agreed_option && (
          <section className="card final">
            <h2>Final decision <span className="tag">final_decision</span></h2>
            <p className="muted">Agreed option: {s.agreed_option.text}</p>
            {s.final_decision && (
              <>
                <p className="decision">{s.final_decision.decision}</p>
                <p className="prose">{s.final_decision.plan}</p>
                <p><strong>First step today:</strong> {s.final_decision.first_step}</p>
                <div className="row">
                  <button className="ghost" disabled={!!busy} onClick={() => composeFinal(s)}>Regenerate</button>
                  <button className="ghost" disabled={!!busy} onClick={() => setS({ ...s, agreed_option: undefined, final_decision: undefined })}>
                    Reopen negotiation
                  </button>
                </div>
              </>
            )}
          </section>
        )}

        {busy && <div className="status loading"><span className="spinner" /> {busy}</div>}
        {error && (
          <div className="status error">
            {error.message}
            <button className="small" onClick={error.retry}>Retry</button>
          </div>
        )}
        <ScrollAnchor dep={JSON.stringify(s).length + (busy ?? "")} />
      </main>
    </div>
  );
}

function AdvisorPromptEditor({ value, locked, onChange }: { value: string; locked: boolean; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(!locked);
  useEffect(() => {
    setOpen(!locked);
  }, [locked]);
  if (!open)
    return (
      <p className="muted">
        {value.slice(0, 140)}{value.length > 140 ? "…" : ""} <button className="link" onClick={() => setOpen(true)}>show</button>
      </p>
    );
  return (
    <>
      <textarea rows={5} value={value} readOnly={locked} onChange={(e) => onChange(e.target.value)} />
      {!locked && value !== DEFAULT_ADVISOR_PROMPT && (
        <button className="link" onClick={() => onChange(DEFAULT_ADVISOR_PROMPT)}>Reset to default</button>
      )}
      {locked && <button className="link" onClick={() => setOpen(false)}>hide</button>}
    </>
  );
}

function AnswerBox(props: { onSubmit: (v: string) => void; disabled?: boolean; placeholder?: string; submitLabel?: string; extra?: React.ReactNode }) {
  const [v, setV] = useState("");
  const submit = () => {
    if (!v.trim() || props.disabled) return;
    props.onSubmit(v.trim());
    setV("");
  };
  return (
    <div className="answer">
      <textarea
        rows={3}
        value={v}
        placeholder={props.placeholder}
        disabled={props.disabled}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit(); }}
      />
      <div className="row">
        <button disabled={props.disabled || !v.trim()} onClick={submit}>{props.submitLabel ?? "Send"}</button>
        {props.extra}
        <span className="muted small-text">⌘/Ctrl+Enter to send</span>
      </div>
    </div>
  );
}

function ScrollAnchor({ dep }: { dep: unknown }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [dep]);
  return <div ref={ref} />;
}
