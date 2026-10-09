// Processes 2–5: executing a conversation_design live.
//  2: agent turns (tool_2 compose -> model generate -> tool_3 speech -> tool_2 compose), looping
//  3: human messages
//  4: operator interventions (intent -> 3 candidates -> select -> impromptu context -> impromptu replies)
//  5: autonomy rules (rule engine picks an intervention type after every turn and on a timer)
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AutonomyRules, ConversationDesign, InterventionIntent, Run, Turn } from '../../shared/types.ts';
import { INTERVENTION_INTENTS } from '../../shared/types.ts';
import { api } from '../api.ts';
import { avatarById, svgUrl } from '../assets.ts';
import { speak, speechAvailable, stopSpeaking } from '../speech.ts';
import SceneView from './SceneView.tsx';

interface Props {
  designs: { id: string; name: string; version: number }[];
  designId: string | null;
  setDesignId: (id: string) => void;
  runId: string | null;
  setRunId: (id: string | null) => void;
}
type RunResp = { run: Run; nextSpeaker?: string | null; turn?: Turn };
type Decision = { type: string; reason: string };

const INTENT_LABEL: Record<InterventionIntent, string> = {
  redirect: 'Redirect to topic',
  encourage_human: 'Draw in the human',
  clarify: 'Clarify',
  deepen: 'Go deeper',
  summarize: 'Summarize',
  wrap_up: 'Wrap up',
};

export default function RunView({ designs, designId, setDesignId, runId, setRunId }: Props) {
  const [design, setDesign] = useState<ConversationDesign | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [busy, setBusy] = useState<string>('');
  const [error, setError] = useState('');
  const [autoplay, setAutoplay] = useState(false);
  const [waitForHuman, setWaitForHuman] = useState(true);
  const [voice, setVoice] = useState(speechAvailable);
  const [speaking, setSpeaking] = useState<string | null>(null);
  const [humanText, setHumanText] = useState('');
  // process 4 state
  const [intent, setIntent] = useState<InterventionIntent>('redirect');
  const [target, setTarget] = useState<string>('');
  const [candidates, setCandidates] = useState<string[]>([]);
  const [chosen, setChosen] = useState<number | null>(null);
  const [steerTurns, setSteerTurns] = useState(1);
  // process 5 state
  const [rules, setRules] = useState<AutonomyRules | null>(null);
  const [kwText, setKwText] = useState('');
  const [decision, setDecision] = useState<Decision | null>(null);

  const busyRef = useRef(false);
  const spokenRef = useRef<Set<string>>(new Set());
  const transcriptRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!designId) return setDesign(null);
    api<ConversationDesign>(`/designs/${designId}`).then(setDesign).catch((e) => setError(e.message));
  }, [designId]);

  useEffect(() => {
    if (!runId) {
      setRun(null);
      return;
    }
    api<RunResp>(`/runs/${runId}`).then((r) => {
      r.run.transcript.forEach((t) => spokenRef.current.add(t.id));
      apply(r);
      setRules(r.run.autonomyRules);
      setKwText(r.run.autonomyRules.topicKeywords.join(', '));
      if (r.run.designId !== designId) setDesignId(r.run.designId);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runId]);

  useEffect(() => {
    transcriptRef.current?.scrollTo({ top: transcriptRef.current.scrollHeight, behavior: 'smooth' });
  }, [run?.transcript.length]);

  const apply = (r: RunResp) => {
    setRun(r.run);
    if (r.nextSpeaker !== undefined) setNext(r.nextSpeaker);
  };

  const agentName = (id: string | null) => design?.agents.find((a) => a.avatarId === id)?.name ?? id ?? '';

  /** tool_3 translate: speak any agent turn not yet spoken. */
  const voiceTurns = useCallback(
    async (turns: Turn[]) => {
      for (const t of turns) {
        if (spokenRef.current.has(t.id)) continue;
        spokenRef.current.add(t.id);
        if (!voice || t.speakerId === 'human' || t.kind === 'system') continue;
        setSpeaking(t.speakerId);
        await speak(t.text, design?.agents.find((a) => a.avatarId === t.speakerId));
        setSpeaking(null);
      }
    },
    [voice, design],
  );

  /** Serialises all calls that may append to the transcript. */
  const act = useCallback(
    async (label: string, fn: () => Promise<RunResp | null | void>) => {
      if (busyRef.current) return null;
      busyRef.current = true;
      setBusy(label);
      setError('');
      try {
        const r = await fn();
        if (r) {
          apply(r);
          await voiceTurns(r.run.transcript);
        }
        return r ?? null;
      } catch (e) {
        setError((e as Error).message);
        setAutoplay(false);
        return null;
      } finally {
        busyRef.current = false;
        setBusy('');
      }
    },
    [voiceTurns],
  );

  /** Process 5 trigger: after every turn and on a timer. */
  const tick = useCallback(async () => {
    if (!run || run.status !== 'running' || !run.autonomyRules.enabled) return;
    await act('Checking autonomy rules…', async () => {
      const r = await api<RunResp & { decision?: Decision; skipped?: boolean }>(`/runs/${run.id}/autonomy/tick`, { body: {} });
      if (r.skipped) return null;
      if (r.decision) setDecision(r.decision);
      return r;
    });
  }, [run, act]);

  const start = async () => {
    if (!designId) return;
    stopSpeaking();
    spokenRef.current = new Set();
    const r = await act('Starting…', () => api<RunResp>('/runs', { body: { designId } }));
    if (r) {
      setRunId(r.run.id);
      setRules(r.run.autonomyRules);
      setKwText('');
      setDecision(null);
      setCandidates([]);
    }
  };

  const nextTurn = async () => {
    if (!run) return;
    const r = await act(`${agentName(next)} is thinking…`, () => api<RunResp>(`/runs/${run.id}/turn`, { body: {} }));
    if (r && r.run.autonomyRules.enabled) await tickAfter(r.run);
  };
  const tickAfter = async (r: Run) => {
    if (r.status !== 'running') return;
    await act('Checking autonomy rules…', async () => {
      const out = await api<RunResp & { decision?: Decision; skipped?: boolean }>(`/runs/${r.id}/autonomy/tick`, { body: {} });
      if (out.skipped) return null;
      if (out.decision) setDecision(out.decision);
      return out;
    });
  };

  // ---- process 2 loop: auto-play ----
  useEffect(() => {
    if (!autoplay || !run || run.status !== 'running' || busy) return;
    const spoken = run.transcript.filter((t) => t.kind !== 'system');
    const last = spoken[spoken.length - 1];
    if (waitForHuman && design && last && last.speakerId !== 'human' && last.text.toLowerCase().includes(design.humanName.toLowerCase())) return;
    const t = setTimeout(nextTurn, 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoplay, run, busy, waitForHuman]);

  // ---- process 5 timer (silence rule) ----
  useEffect(() => {
    if (!run?.autonomyRules.enabled || run.status !== 'running') return;
    const t = setInterval(() => {
      if (!busyRef.current) tick();
    }, 5000);
    return () => clearInterval(t);
  }, [run?.autonomyRules.enabled, run?.status, tick]);

  // ---- process 3 ----
  const sendHuman = async () => {
    if (!run || !humanText.trim()) return;
    const text = humanText;
    const r = await act('Sending…', () => api<RunResp>(`/runs/${run.id}/human`, { body: { text } }));
    if (r) {
      setHumanText('');
      if (r.run.autonomyRules.enabled) await tickAfter(r.run);
    }
  };

  // ---- process 4 ----
  const proposeCandidates = async () => {
    if (!run) return;
    setCandidates([]);
    setChosen(null);
    await act('Generating candidate messages…', async () => {
      const r = await api<RunResp & { candidates: string[]; agentId: string }>(`/runs/${run.id}/intervention/candidates`, { body: { intent, agentId: target || next } });
      setCandidates(r.candidates);
      setTarget(r.agentId);
      setChosen(0);
      return { run: r.run };
    });
  };
  const applyCandidate = async () => {
    if (!run || chosen === null) return;
    const r = await act(`${agentName(target)} is following your direction…`, () =>
      api<RunResp>(`/runs/${run.id}/intervention/apply`, { body: { intent, chosenMessage: candidates[chosen], agentId: target, turns: steerTurns } }),
    );
    if (r) setCandidates([]);
  };

  // ---- process 5 ----
  const saveRules = async (patch: Partial<AutonomyRules>) => {
    if (!run || !rules) return;
    const next = { ...rules, ...patch, topicKeywords: kwText.split(',').map((s) => s.trim()).filter(Boolean) };
    setRules(next);
    const r = await api<RunResp & { decision: Decision | null }>(`/runs/${run.id}/autonomy`, { method: 'PUT', body: next });
    setRun(r.run);
    setDecision(r.decision);
  };

  const end = async () => {
    if (!run) return;
    setAutoplay(false);
    stopSpeaking();
    const r = await api<RunResp>(`/runs/${run.id}/end`, { body: {} });
    setRun(r.run);
  };

  const snippet = design && run ? design.snippets.find((s) => s.nodeId === run.currentNodeId) : null;
  const scene = design && snippet ? design.draft.scenes.find((s) => s.id === snippet.sceneId) : null;
  const lastAgentTurn = run ? [...run.transcript].reverse().find((t) => t.kind !== 'system' && t.speakerId !== 'human' && t.snippetId === run.currentNodeId) : null;
  const names = Object.fromEntries(design?.agents.map((a) => [a.avatarId, a.name]) ?? []);
  const running = run?.status === 'running';

  return (
    <div className="run">
      <div className="studio-head">
        <select value={designId ?? ''} onChange={(e) => { setDesignId(e.target.value); setRunId(null); }}>
          <option value="">— choose a compiled design —</option>
          {designs.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name} (v{d.version})
            </option>
          ))}
        </select>
        <button className="primary" onClick={start} disabled={!designId || !!busy}>
          ▶ Start new run
        </button>
        {run && (
          <span className="muted">
            {run.id} · {run.status} · design v{run.designVersion}
          </span>
        )}
        <span className="grow" />
        {running && (
          <button className="danger" onClick={end}>
            ■ End run
          </button>
        )}
      </div>
      {error && <div className="status err">{error}</div>}
      {!run ? (
        <div className="empty panel">
          <p>Compile a design in the Design tab, choose it above and start a run.</p>
        </div>
      ) : (
        <div className="run-grid">
          <div className="run-main">
            {scene && (
              <SceneView
                scene={scene}
                names={names}
                speakingId={speaking}
                bubble={lastAgentTurn ? { avatarId: lastAgentTurn.speakerId, text: lastAgentTurn.text } : null}
              />
            )}
            <div className="snippet-bar">
              <b>{snippet?.title}</b> · turn {run.turnsInSnippet}/{snippet?.maxTurns}
              {run.impromptu && (
                <span className="tag warn">
                  Steering {agentName(run.impromptu.agentId)}: {INTENT_LABEL[run.impromptu.intent]} · {run.impromptu.turnsLeft} turn(s) left
                  <button className="link" onClick={async () => setRun((await api<RunResp>(`/runs/${run.id}/intervention/clear`, { body: {} })).run)}>
                    clear
                  </button>
                </span>
              )}
            </div>
            <div className="transcript" ref={transcriptRef}>
              {run.transcript.map((t) => (
                <TurnRow key={t.id} t={t} />
              ))}
              {busy && <div className="turn pending">{busy}</div>}
            </div>
            {/* Process 3: human message */}
            <form
              className="human-input"
              onSubmit={(e) => {
                e.preventDefault();
                sendHuman();
              }}
            >
              <input
                value={humanText}
                onChange={(e) => setHumanText(e.target.value)}
                placeholder={running ? `Speak as ${design?.humanName ?? 'the human'}…` : 'Run has ended'}
                disabled={!running}
              />
              <button className="primary" disabled={!running || !humanText.trim() || !!busy}>
                Send
              </button>
            </form>
          </div>

          <div className="run-side">
            <div className="panel">
              <h3>Conversation</h3>
              <div className="row">
                <button className="primary" onClick={nextTurn} disabled={!running || !!busy}>
                  Next turn{next ? `: ${agentName(next)}` : ''}
                </button>
                {busy && <span className="spinner" />}
              </div>
              <label className="check">
                <input type="checkbox" checked={autoplay} onChange={(e) => setAutoplay(e.target.checked)} disabled={!running} /> Auto-play agent turns
              </label>
              <label className="check">
                <input type="checkbox" checked={waitForHuman} onChange={(e) => setWaitForHuman(e.target.checked)} /> Pause auto-play when an agent addresses {design?.humanName}
              </label>
              <label className="check">
                <input type="checkbox" checked={voice} disabled={!speechAvailable} onChange={(e) => { setVoice(e.target.checked); if (!e.target.checked) stopSpeaking(); }} /> Speak agent messages
                {!speechAvailable && <small className="muted"> (no speech synthesis in this browser)</small>}
              </label>
            </div>

            {/* Process 4 */}
            <div className="panel">
              <h3>Operator intervention</h3>
              <div className="intent-grid">
                {INTERVENTION_INTENTS.map((i) => (
                  <button key={i} className={intent === i ? 'active' : ''} onClick={() => setIntent(i)}>
                    {INTENT_LABEL[i]}
                  </button>
                ))}
              </div>
              <label>
                Speaker
                <select value={target || next || ''} onChange={(e) => setTarget(e.target.value)}>
                  {snippet?.agentIds.map((id) => (
                    <option key={id} value={id}>
                      {agentName(id)}
                    </option>
                  ))}
                </select>
              </label>
              <button onClick={proposeCandidates} disabled={!running || !!busy}>
                {candidates.length ? '↻ Regenerate candidates' : 'Generate candidate messages'}
              </button>
              {candidates.length > 0 && (
                <div className="candidates">
                  {candidates.map((c, i) => (
                    <label key={i} className={`candidate ${chosen === i ? 'on' : ''}`}>
                      <input type="radio" name="cand" checked={chosen === i} onChange={() => setChosen(i)} /> {c}
                    </label>
                  ))}
                  <label className="inline">
                    Keep steering for
                    <select value={steerTurns} onChange={(e) => setSteerTurns(Number(e.target.value))}>
                      {[1, 2, 3, 4, 5].map((n) => (
                        <option key={n} value={n}>
                          {n} turn{n > 1 ? 's' : ''}
                        </option>
                      ))}
                    </select>
                    of {agentName(target)}
                  </label>
                  <div className="row">
                    <button className="primary" onClick={applyCandidate} disabled={chosen === null || !!busy}>
                      Use selected
                    </button>
                    <button onClick={() => setCandidates([])}>Discard</button>
                  </div>
                </div>
              )}
            </div>

            {/* Process 5 */}
            {rules && (
              <div className="panel">
                <h3>Autonomy rules</h3>
                <label className="check">
                  <input type="checkbox" checked={rules.enabled} onChange={(e) => saveRules({ enabled: e.target.checked })} disabled={!running} /> Let the system intervene by itself
                </label>
                <div className="form compact">
                  <label>
                    Invite the human after silence of (s)
                    <input type="number" min={0} value={rules.silenceSec} onChange={(e) => setRules({ ...rules, silenceSec: Number(e.target.value) })} onBlur={() => saveRules({})} />
                  </label>
                  <label>
                    Balance when one agent exceeds share
                    <input type="number" min={0.3} max={1} step={0.05} value={rules.dominanceShare} onChange={(e) => setRules({ ...rules, dominanceShare: Number(e.target.value) })} onBlur={() => saveRules({})} />
                  </label>
                  <label>
                    Window (turns)
                    <input type="number" min={2} value={rules.window} onChange={(e) => setRules({ ...rules, window: Number(e.target.value) })} onBlur={() => saveRules({})} />
                  </label>
                  <label>
                    Topic keywords (redirect if absent)
                    <input value={kwText} onChange={(e) => setKwText(e.target.value)} onBlur={() => saveRules({})} placeholder="comma, separated" />
                  </label>
                  <label>
                    Wrap up after turns (0 = never)
                    <input type="number" min={0} value={rules.wrapUpAfter} onChange={(e) => setRules({ ...rules, wrapUpAfter: Number(e.target.value) })} onBlur={() => saveRules({})} />
                  </label>
                  <label>
                    Cooldown between interventions (turns)
                    <input type="number" min={1} value={rules.cooldownTurns} onChange={(e) => setRules({ ...rules, cooldownTurns: Number(e.target.value) })} onBlur={() => saveRules({})} />
                  </label>
                </div>
                {decision && (
                  <p className="muted">
                    Last check: <b>{decision.type}</b> — {decision.reason}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function TurnRow({ t }: { t: Turn }) {
  if (t.kind === 'system') return <div className="turn system">— {t.text} —</div>;
  const av = avatarById(t.speakerId);
  return (
    <div className={`turn ${t.speakerId === 'human' ? 'human' : 'agent'} kind-${t.kind}`}>
      {av ? <img src={svgUrl(av.svg)} alt="" /> : <span className="human-dot">🙂</span>}
      <div>
        <div className="who">
          {t.speakerName}
          {t.kind === 'impromptu' && <span className="tag warn" title={t.meta?.chosen}>operator: {t.meta?.intent}</span>}
          {t.kind === 'autonomous' && <span className="tag auto" title={t.meta?.reason}>auto: {t.meta?.type}</span>}
          <span className="time">{new Date(t.ts).toLocaleTimeString()}</span>
        </div>
        <div className="text">{t.text}</div>
      </div>
    </div>
  );
}
