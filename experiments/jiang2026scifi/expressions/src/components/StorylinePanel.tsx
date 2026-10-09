// Process 4 — consistent storyline generation.
// canvas_3 -[human select]-> target_story_block_1 -[human specify]-> storyline_settings_1
// -[tool extract]-> consistency_frame_1 -[model_1 generate]~-> storyline_candidates_1*
// -[model_2 evaluate]~-> consistency_assessment_1 -[tool execute]-> back to consistency_frame_1 + storyline_settings_1
// The tool execute step is a check in code: when no candidate passes, it loops back and generates again
// (up to maxRounds). Every round is kept so the writer can compare them.
import { useEffect, useState } from 'react';
import type {
  ConsistencyAssessment,
  ConsistencyFrame,
  StoryBlock,
  StorylineCandidate,
  StorylineSettings,
} from '../../shared/types.ts';
import { extractConsistencyFrame } from '../../shared/tools/consistencyFrame.ts';
import { executeConsistencyCheck } from '../../shared/tools/consistencyCheck.ts';
import { api } from '../api.ts';
import type { CanvasApi } from '../state/canvasStore.ts';
import { uid, usePersistentState } from '../state/usePersistentState.ts';
import { Collapsible, StepList, TargetBanner, markInterrupted, setStep, type StepState } from './common.tsx';

interface StorylineRound {
  candidates?: StorylineCandidate[];
  assessment?: ConsistencyAssessment;
  passing?: number[];
}
export interface StorylineRun {
  id: string;
  at: number;
  targetId: string;
  targetTitle: string;
  settings: StorylineSettings;
  steps: StepState[];
  frame?: ConsistencyFrame;
  rounds: StorylineRound[];
  added: Record<string, string>; // "round:candidate" -> new block id
  error?: string;
  outcome?: string;
}

const roundSteps = (n: number): StepState[] => [
  { key: `gen${n}`, label: `Round ${n}: [model_1 generate]~ → storyline_candidates*`, status: 'pending' },
  { key: `eval${n}`, label: `Round ${n}: [model_2 evaluate]~ → consistency_assessment`, status: 'pending' },
  { key: `exec${n}`, label: `Round ${n}: [tool execute] consistency check`, status: 'pending' },
];

interface Props {
  target: StoryBlock | undefined;
  canvasApi: CanvasApi;
  settings: StorylineSettings;
  setSettings: (s: StorylineSettings) => void;
}

export function StorylinePanel({ target, canvasApi, settings, setSettings }: Props) {
  const [runs, setRuns] = usePersistentState<StorylineRun[]>('storycanvas.storylineRuns', () => []);
  const [busy, setBusy] = useState(false);
  useEffect(() => setRuns(markInterrupted), [setRuns]);
  const update = (id: string, f: (r: StorylineRun) => StorylineRun) => setRuns((rs) => rs.map((r) => (r.id === id ? f(r) : r)));
  const set = (patch: Partial<StorylineSettings>) => setSettings({ ...settings, ...patch });

  async function run() {
    if (!target) return;
    const s = { ...settings };
    const id = uid('run');
    const steps: StepState[] = [{ key: 'frame', label: '[tool extract] → consistency_frame', status: 'running' }, ...roundSteps(1)];
    setRuns((rs) => [{ id, at: Date.now(), targetId: target.id, targetTitle: target.title, settings: s, steps, rounds: [], added: {} }, ...rs]);
    setBusy(true);
    let key = 'frame';
    try {
      // [tool extract] canvas_3 + target_story_block_1 -> consistency_frame_1
      const frame = extractConsistencyFrame(canvasApi.canvas, target.id);
      update(id, (r) => ({ ...r, frame, steps: setStep(r.steps, 'frame', 'done') }));

      for (let round = 1; ; round++) {
        if (round > 1) update(id, (r) => ({ ...r, steps: [...r.steps, ...roundSteps(round)] }));
        update(id, (r) => ({ ...r, rounds: [...r.rounds, {}], steps: setStep(r.steps, `gen${round}`, 'running') }));
        const setRound = (patch: StorylineRound) =>
          update(id, (r) => ({ ...r, rounds: r.rounds.map((x, i) => (i === round - 1 ? { ...x, ...patch } : x)) }));

        key = `gen${round}`;
        const candidates = await api.storylineGenerate(s, frame);
        setRound({ candidates });
        update(id, (r) => ({ ...r, steps: setStep(setStep(r.steps, `gen${round}`, 'done'), `eval${round}`, 'running') }));

        key = `eval${round}`;
        const assessment = await api.storylineEvaluate(s, frame, candidates);
        setRound({ assessment });
        update(id, (r) => ({ ...r, steps: setStep(setStep(r.steps, `eval${round}`, 'done'), `exec${round}`, 'running') }));

        key = `exec${round}`;
        const check = executeConsistencyCheck(candidates, assessment, s, round);
        setRound({ passing: check.passing });
        update(id, (r) => ({ ...r, steps: setStep(r.steps, `exec${round}`, 'done') }));
        if (!check.regenerate) {
          update(id, (r) => ({
            ...r,
            outcome: check.passing.length
              ? `${check.passing.length} consistent candidate${check.passing.length > 1 ? 's' : ''} in round ${round}.`
              : `No candidate reached score ${s.minScore} after ${round} round${round > 1 ? 's' : ''}; showing all rounds for review.`,
          }));
          break;
        }
      }
    } catch (e) {
      update(id, (r) => ({ ...r, error: (e as Error).message, steps: setStep(r.steps, key, 'error') }));
    } finally {
      setBusy(false);
    }
  }

  // P1 [human expand]: the writer may put a candidate on the canvas as a new plot block
  function addToCanvas(r: StorylineRun, roundIdx: number, cIdx: number, c: StorylineCandidate) {
    const t = canvasApi.canvas.blocks.find((b) => b.id === r.targetId);
    const text = `${c.summary}\n\n${c.beats.map((b, i) => `${i + 1}. ${b}`).join('\n')}`;
    const newId = canvasApi.addBlock('plot', { title: c.title, text }, t?.id);
    update(r.id, (x) => ({ ...x, added: { ...x.added, [`${roundIdx}:${cIdx}`]: newId } }));
  }

  return (
    <div className="panel">
      <p className="panel-intro">
        Pick a plot block and generate storyline candidates. A second model checks each against your characters, settings and
        earlier events; inconsistent rounds are regenerated automatically.
      </p>
      <TargetBanner block={target} label="Target story block" hint="Click a plot block on the canvas." />

      {/* storyline_settings_1 (instruction record) — human specify */}
      <fieldset className="settings" disabled={!target}>
        <div>
          <span className="label-text">Direction</span>
          <div className="seg" role="radiogroup" aria-label="Direction">
            {(
              [
                ['continue', 'What happens next'],
                ['bridge', 'Bridge to next block'],
                ['alternative', 'Alternative version'],
              ] as const
            ).map(([k, l]) => (
              <button key={k} type="button" className={settings.direction === k ? 'on' : ''} onClick={() => set({ direction: k })}>
                {l}
              </button>
            ))}
          </div>
        </div>
        <div className="grid3">
          <label>
            Candidates
            <input type="number" min={1} max={5} value={settings.count} onChange={(e) => set({ count: Number(e.target.value) })} />
          </label>
          <label>
            Beats each
            <input type="number" min={2} max={8} value={settings.beats} onChange={(e) => set({ beats: Number(e.target.value) })} />
          </label>
          <label>
            Min. consistency
            <select value={settings.minScore} onChange={(e) => set({ minScore: Number(e.target.value) })}>
              {[3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n} / 5
                </option>
              ))}
            </select>
          </label>
        </div>
        <label>
          Guidance <span className="muted small">(optional)</span>
          <input value={settings.guidance} placeholder="e.g. Tobin should betray Mara" onChange={(e) => set({ guidance: e.target.value })} />
        </label>
        <button className="primary" disabled={!target || busy} onClick={run}>
          {busy ? 'Working…' : runs.length ? 'Generate storylines again' : 'Generate storylines'}
        </button>
        {target && target.kind !== 'plot' && <p className="muted small">Tip: storylines work best from a plot block.</p>}
      </fieldset>

      <div className="runs">
        {runs.map((r, i) => (
          <section key={r.id} className="run">
            <header className="run-head">
              <span>
                Run {runs.length - i} · <strong>{r.targetTitle}</strong> · {r.settings.direction}
              </span>
              <button className="ghost small" onClick={() => setRuns((rs) => rs.filter((x) => x.id !== r.id))} title="Remove this run">
                ✕
              </button>
            </header>
            <StepList steps={r.steps} />
            {r.error && <p className="error">{r.error}</p>}
            {r.outcome && <p className="outcome">{r.outcome}</p>}
            {r.frame && (
              <Collapsible title="Consistency frame">
                <FrameView frame={r.frame} />
              </Collapsible>
            )}
            {r.rounds.map((round, ri) => (
              <div key={ri} className="round">
                {r.rounds.length > 1 && <div className="round-label">Round {ri + 1}</div>}
                {round.candidates?.map((c, ci) => {
                  const a = round.assessment?.assessments.find((x) => x.candidateIndex === ci);
                  const pass = round.passing?.includes(ci);
                  const addedId = r.added[`${ri}:${ci}`];
                  return (
                    <div key={ci} className={`cand ${round.passing ? (pass ? 'pass' : 'fail') : ''}`}>
                      <div className="cand-main">
                        <div className="insp-title">{c.title}</div>
                        <p className="small">{c.summary}</p>
                        <ol className="beats">
                          {c.beats.map((b, bi) => (
                            <li key={bi}>{b}</li>
                          ))}
                        </ol>
                        {addedId ? (
                          <span className="ok small">✓ Added to canvas</span>
                        ) : (
                          <button className={pass ? 'small' : 'ghost small'} onClick={() => addToCanvas(r, ri, ci, c)}>
                            Add to canvas
                          </button>
                        )}
                      </div>
                      {/* consistency_assessment shown next to what it judges */}
                      <aside className="assess">
                        {a ? (
                          <>
                            <div className="score" aria-label={`Consistency ${a.score} of 5`}>
                              {[1, 2, 3, 4, 5].map((n) => (
                                <span key={n} className={n <= a.score ? 'pip on' : 'pip'} />
                              ))}
                              <span className="small">{a.score}/5</span>
                            </div>
                            <div className={`verdict ${pass ? 'ok' : 'bad'}`}>{pass ? 'Consistent' : a.consistent ? 'Below threshold' : 'Inconsistent'}</div>
                            {a.issues.length > 0 && (
                              <ul className="issues">
                                {a.issues.map((x, k) => (
                                  <li key={k}>{x}</li>
                                ))}
                              </ul>
                            )}
                          </>
                        ) : (
                          <span className="muted small">{round.candidates ? 'Assessing…' : ''}</span>
                        )}
                      </aside>
                    </div>
                  );
                })}
              </div>
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}

function FrameView({ frame }: { frame: ConsistencyFrame }) {
  const list = (title: string, bs: ConsistencyFrame['preceding']) => (
    <div>
      <div className="muted small">{title}</div>
      {bs.length ? (
        <ul>
          {bs.map((b, i) => (
            <li key={i}>
              <strong>{b.title}</strong> — {b.text}
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">none</p>
      )}
    </div>
  );
  return (
    <div className="frame">
      {list('Characters', frame.characters)}
      {list('Settings', frame.settings)}
      {list('Before', frame.preceding)}
      {list('Target', [frame.target])}
      {list('After', frame.following)}
    </div>
  );
}
