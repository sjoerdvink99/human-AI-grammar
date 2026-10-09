// Processes 2–5: simulate group dialogue, with a real human, human-controlled or autonomous interventions.
import { useEffect, useReducer, useRef, useState } from 'react';
import { httpModel, api } from '../api';
import { SceneStage } from '../authoring/SceneEditor';
import { SERIES } from '../analytics/Dashboard';
import { fmtMs } from '../analytics/analyze';
import type { AutonomyRules, ConversationDesign, HumanMode, InterventionIntent, SavedRun } from '../types';
import { INTENT_LABELS, INTERVENTION_INTENTS } from '../types';
import { Orchestrator } from './orchestrator';
import { cancelSpeech, makeSpeaker, speechAvailable } from './speech';

const MODES: { value: HumanMode; label: string; help: string }[] = [
  { value: 'none', label: 'AI only', help: 'Agents converse; the human participant stays silent.' },
  { value: 'real', label: 'I play the human', help: 'You type the human participant’s lines when their turn comes.' },
  { value: 'controlled', label: 'Simulated human · I steer', help: 'Pick an intent, review AI-drafted interjections, approve one; agents react impromptu.' },
  { value: 'autonomous', label: 'Simulated human · autonomous', help: 'The simulated human interjects on its own by fixed or random rules.' },
];

export function runParticipants(design: ConversationDesign): SavedRun['participants'] {
  return design.participants.map((p, i) => ({ id: p.id, name: p.name, kind: p.kind, color: SERIES[i % SERIES.length] }));
}

export function toSavedRun(o: Orchestrator, mode: SavedRun['mode'], name?: string): SavedRun {
  const d = o.design;
  const parts = runParticipants(d);
  if (o.transcript.some((e) => e.speakerId === 'guest-human')) parts.push({ id: 'guest-human', name: 'Guest', kind: 'human', color: SERIES[parts.length % SERIES.length] });
  return {
    id: `run-${Date.now().toString(36)}`,
    name: name ?? `${d.title} · ${MODES.find((m) => m.value === mode)?.label ?? mode} · ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
    designId: d.id,
    designVersion: d.version,
    designTitle: d.title,
    mode,
    createdAt: new Date().toISOString(),
    transcript: o.transcript,
    participants: parts,
  };
}

function AutonomyPanel({ rules, setRules }: { rules: AutonomyRules; setRules: (r: AutonomyRules) => void }) {
  return (
    <div className="form autonomy">
      <label>
        Rule
        <select value={rules.mode} onChange={(e) => setRules({ ...rules, mode: e.target.value as AutonomyRules['mode'] })}>
          <option value="fixed">Fixed: every N turns</option>
          <option value="random">Random: probability per turn</option>
        </select>
      </label>
      {rules.mode === 'fixed' ? (
        <label>
          Every N turns
          <input type="number" min={1} max={20} value={rules.everyNTurns} onChange={(e) => setRules({ ...rules, everyNTurns: Math.max(1, +e.target.value || 1) })} />
        </label>
      ) : (
        <label>
          Probability {Math.round(rules.probability * 100)}%
          <input type="range" min={0.05} max={0.9} step={0.05} value={rules.probability} onChange={(e) => setRules({ ...rules, probability: +e.target.value })} />
        </label>
      )}
      <div className="wide">
        Allowed interjection types
        <div className="chips">
          {INTERVENTION_INTENTS.map((t) => (
            <label key={t} className="chip">
              <input
                type="checkbox"
                checked={rules.allowedTypes.includes(t)}
                onChange={(e) => setRules({ ...rules, allowedTypes: e.target.checked ? [...rules.allowedTypes, t] : rules.allowedTypes.filter((x) => x !== t) })}
              />
              {INTENT_LABELS[t]}
            </label>
          ))}
        </div>
      </div>
    </div>
  );
}

export function SimulationView({ design, onRunSaved }: { design: ConversationDesign | null; onRunSaved: (r: SavedRun) => void }) {
  const [mode, setMode] = useState<HumanMode>('none');
  const [speechOn, setSpeechOn] = useState(speechAvailable());
  const speechRef = useRef(speechOn);
  speechRef.current = speechOn;
  const [impromptuTurns, setImpromptuTurns] = useState(3);
  const [rules, setRules] = useState<AutonomyRules>({ mode: 'fixed', everyNTurns: 4, probability: 0.25, allowedTypes: ['question', 'topic_shift', 'disagree'] });
  const [orch, setOrch] = useState<Orchestrator | null>(null);
  const [, force] = useReducer((x: number) => x + 1, 0);
  const [humanText, setHumanText] = useState('');
  const [savedId, setSavedId] = useState<string | null>(null);
  const [saveError, setSaveError] = useState('');
  const transcriptRef = useRef<HTMLDivElement>(null);

  useEffect(() => (orch ? (orch.onChange(force) as () => void) : undefined), [orch]);
  useEffect(() => {
    transcriptRef.current?.scrollTo({ top: transcriptRef.current.scrollHeight, behavior: 'smooth' });
  });
  useEffect(() => () => cancelSpeech(), []);
  // keep autonomy_rules live during an autonomous run
  useEffect(() => {
    if (orch) orch.opts.autonomyRules = rules;
  }, [rules, orch]);

  // persist the run (saved_runs) when it finishes or is stopped
  useEffect(() => {
    if (!orch || savedId) return;
    if ((orch.status === 'finished' || orch.status === 'stopped' || orch.status === 'error') && orch.transcript.some((e) => e.kind !== 'system')) {
      const run = toSavedRun(orch, orch.opts.mode);
      setSavedId(run.id);
      api
        .saveRun(run)
        .then(onRunSaved)
        .catch((e) => setSaveError(String(e)));
    }
  });

  if (!design) return <div className="panel empty">Compile and save a design in the Author tab first.</div>;

  const running = orch && !['finished', 'stopped', 'error', 'idle'].includes(orch.status);
  const start = () => {
    cancelSpeech();
    const o = new Orchestrator(design, httpModel, makeSpeaker(() => speechRef.current), { mode, autonomyRules: rules, impromptuTurns });
    setOrch(o);
    setSavedId(null);
    setSaveError('');
    void o.start();
  };
  const stop = () => {
    cancelSpeech();
    orch?.stop();
  };

  const o = orch;
  const scene = o?.currentScene ?? design.scenes.find((s) => s.id === design.flow.nodes.find((n) => n.id === design.order[0])?.sceneId) ?? design.scenes[0];
  const bubbles: Record<string, string> = {};
  if (o) {
    const last = [...o.transcript].reverse().find((e) => e.kind !== 'system');
    if (last && o.activity.kind === 'speaking') bubbles[last.speakerId] = last.text.length > 140 ? last.text.slice(0, 140) + '…' : last.text;
    if (o.activity.kind === 'thinking' && o.activity.speakerId) bubbles[o.activity.speakerId] = '…';
  }
  const human = o?.humanParticipant ?? design.participants.find((p) => p.kind === 'human');
  const colorOf = (id: string) => SERIES[design.participants.findIndex((p) => p.id === id) % SERIES.length] ?? '#888';

  const submitHuman = () => {
    if (!o || o.status !== 'awaiting_human' || !humanText.trim()) return;
    o.submitHumanMessage(humanText);
    setHumanText('');
  };

  return (
    <div className="simulate">
      <div className="panel sim-controls">
        <div className="row wrap">
          <b>{design.title}</b>
          <span className="muted small">v{design.version}</span>
          <div className="segmented">
            {MODES.map((m) => (
              <button key={m.value} className={mode === m.value ? 'on' : ''} disabled={!!running} onClick={() => setMode(m.value)} title={m.help}>
                {m.label}
              </button>
            ))}
          </div>
          <label className="small">
            <input type="checkbox" checked={speechOn} disabled={!speechAvailable()} onChange={(e) => setSpeechOn(e.target.checked)} /> Speech
          </label>
          {!running ? (
            <button className="primary" onClick={start}>
              ▶ {o ? 'Restart preview' : 'Start preview'}
            </button>
          ) : (
            <>
              {o!.status === 'paused' ? <button onClick={() => o!.resume()}>Resume</button> : <button onClick={() => o!.pause()}>Pause</button>}
              <button onClick={stop}>■ Stop</button>
            </>
          )}
          {o && (
            <span className={`status st-${o.status}`}>
              {o.status.replace('_', ' ')}
              {o.currentSnippet && ` · segment ${o.snippetIdx + 1}/${design.order.length}, turn ${o.turnInSnippet + 1}/${o.currentSnippet.settings.turns}`}
            </span>
          )}
        </div>
        <p className="muted small">{MODES.find((m) => m.value === mode)?.help}</p>
        {mode !== 'none' && !design.participants.some((p) => p.kind === 'human') && (
          <div className="warning">⚠️ The design has no human participant; a generic “Guest” will be used.</div>
        )}
        {mode === 'real' && human && !design.scenes.some((s) => s.placements.some((pl) => pl.refId === human.id)) && (
          <div className="warning">⚠️ {human.name} is not placed in any scene, so they never get a turn.</div>
        )}
        {o?.error && <div className="error">Error: {o.error}</div>}
        {saveError && <div className="error">Could not save run: {saveError}</div>}
        {savedId && <div className="muted small">Run saved for verification ✓</div>}
      </div>

      <div className="sim-body">
        <div className="sim-left">
          <div className="panel">
            <h3>{scene?.name ?? 'Scene'}</h3>
            {scene && (
              <SceneStage
                draft={design}
                scene={scene}
                updateScene={() => {}}
                readOnly
                speakingId={o?.activity.kind === 'speaking' ? o.activity.speakerId : null}
                thinkingId={o?.activity.kind === 'thinking' ? o.activity.speakerId : null}
                bubbles={bubbles}
              />
            )}
            <div className="activity">{o?.activity.label ?? (o?.status === 'awaiting_human' ? 'Waiting for you…' : '')}</div>
          </div>

          {/* process 3 */}
          {mode === 'real' && (
            <div className={`panel human-input ${o?.status === 'awaiting_human' ? 'your-turn' : ''}`}>
              <h3>You are {human?.name ?? 'the human participant'}</h3>
              {o?.humanTurnApproaching && o.status !== 'awaiting_human' && <div className="approaching">⏳ Your turn is coming up next — get ready.</div>}
              {o?.status === 'awaiting_human' && <div className="approaching now">🎤 It’s your turn.</div>}
              <div className="row">
                <textarea
                  rows={2}
                  value={humanText}
                  onChange={(e) => setHumanText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      submitHuman();
                    }
                  }}
                  placeholder="Type what you say…"
                  disabled={!o || ['finished', 'stopped', 'idle', 'error'].includes(o.status)}
                />
                <div className="col">
                  <button className="primary" onClick={submitHuman} disabled={o?.status !== 'awaiting_human' || !humanText.trim()}>
                    Say
                  </button>
                  <button onClick={() => o?.submitHumanMessage('')} disabled={o?.status !== 'awaiting_human'}>
                    Pass
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* process 4 */}
          {mode === 'controlled' && (
            <div className="panel intervene">
              <div className="row spread">
                <h3>Steer {human?.name ?? 'the simulated human'}</h3>
                <label className="small">
                  Impromptu reactions{' '}
                  <input type="number" min={0} max={8} value={impromptuTurns} disabled={!!running} onChange={(e) => setImpromptuTurns(Math.max(0, +e.target.value || 0))} style={{ width: 48 }} />
                </label>
              </div>
              <div className="chips">
                {INTERVENTION_INTENTS.map((t) => (
                  <button
                    key={t}
                    className={`chip ${o?.pendingIntent === t ? 'on' : ''}`}
                    disabled={!running || o!.status === 'generating_candidates' || o!.status === 'awaiting_selection' || !!o!.impromptu}
                    onClick={() => o!.requestCandidates(t as InterventionIntent)}
                  >
                    {INTENT_LABELS[t]}
                  </button>
                ))}
              </div>
              {o?.status === 'generating_candidates' && <div className="muted">Drafting interjections… (conversation pauses after the current turn)</div>}
              {o?.status === 'awaiting_selection' && (
                <div className="candidates">
                  <p className="muted small">Choose one to insert as {human?.name}:</p>
                  {o.candidates.map((c, i) => (
                    <div key={i} className="candidate">
                      <div>{c}</div>
                      <button className="primary" onClick={() => o.approveCandidate(c)}>
                        Approve
                      </button>
                    </div>
                  ))}
                  <div className="row">
                    <button onClick={() => o.requestCandidates(o.pendingIntent!)}>↻ Regenerate</button>
                    <button onClick={() => o.cancelIntervention()}>Discard</button>
                  </div>
                </div>
              )}
              {o?.impromptu && (
                <div className="impromptu">
                  Impromptu phase: {o.impromptu.totalTurns - o.impromptu.remainingTurns}/{o.impromptu.totalTurns} reactions to “{o.impromptu.triggerText.slice(0, 80)}”
                </div>
              )}
            </div>
          )}

          {/* process 5 */}
          {mode === 'autonomous' && (
            <div className="panel">
              <h3>Autonomy rules for {human?.name ?? 'the simulated human'}</h3>
              <AutonomyPanel rules={rules} setRules={setRules} />
              {o?.lastAutonomous && <div className="muted small">Last automatic interjection type: {INTENT_LABELS[o.lastAutonomous.type]}</div>}
            </div>
          )}

          {o?.lastPrompt && (
            <details className="panel">
              <summary>Last composed prompt</summary>
              <pre>{o.lastPrompt}</pre>
            </details>
          )}
        </div>

        <div className="panel sim-transcript">
          <h3>Transcript</h3>
          <div className="transcript" ref={transcriptRef}>
            {!o && <p className="muted">Press Start preview to run the conversation.</p>}
            {o?.transcript.map((e) =>
              e.kind === 'system' ? (
                <div key={e.id} className="entry kind-system">
                  <em>{e.text}</em>
                </div>
              ) : (
                <div key={e.id} className={`entry kind-${e.kind}`}>
                  <span className="time">{fmtMs(e.t)}</span>
                  <b style={{ borderBottom: `3px solid ${colorOf(e.speakerId)}` }}>{e.speakerName}</b>
                  {e.kind !== 'scripted' && <span className="badge">{e.kind}{e.intent ? ` · ${INTENT_LABELS[e.intent]}` : ''}</span>}
                  <div>{e.text}</div>
                </div>
              ),
            )}
            {o?.activity.kind === 'thinking' && <div className="entry typing">{o.activity.label}</div>}
          </div>
        </div>
      </div>
    </div>
  );
}
