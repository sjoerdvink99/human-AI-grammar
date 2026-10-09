// Process 3 — trope transformation.
// (canvas_2 + trope_database_1) -[human select]-> target_block_2 -[human specify]-> transformation_settings_1
// -[tool match]-> seed_trope_2 -[model_1 extract]-> implicit_constraints_1* -[model_1 expand]~-> constraint_changes_1*
// -[model_1 generate]~-> transformation_inspirations_1* -[human modify]-> canvas_2 (loop)
import { useEffect, useState } from 'react';
import type { MatchedTrope, StoryBlock, TransformationInspiration, TransformationSettings, Trope } from '../../shared/types.ts';
import { api } from '../api.ts';
import type { CanvasApi } from '../state/canvasStore.ts';
import { uid, usePersistentState } from '../state/usePersistentState.ts';
import { applyInspiration, revertInspiration } from '../state/applyInspiration.ts';
import { InspirationCard, StepList, TargetBanner, TropeCard, markInterrupted, setStep, type AppliedRecord, type StepState } from './common.tsx';

export interface TransformationRun {
  id: string;
  at: number;
  targetId: string;
  targetTitle: string;
  settings: TransformationSettings;
  steps: StepState[];
  seedTrope?: MatchedTrope;
  implicitConstraints?: string[];
  constraintChanges?: string[];
  inspirations?: TransformationInspiration[];
  applied: Record<number, AppliedRecord>;
  error?: string;
}

const STEPS = (): StepState[] => [
  { key: 'seed', label: '[tool match] → seed_trope', status: 'pending' },
  { key: 'extract', label: '[model_1 extract] → implicit_constraints*', status: 'pending' },
  { key: 'expand', label: '[model_1 expand]~ → constraint_changes*', status: 'pending' },
  { key: 'generate', label: '[model_1 generate]~ → transformation_inspirations*', status: 'pending' },
];

interface Props {
  target: StoryBlock | undefined;
  canvasApi: CanvasApi;
  tropes: Trope[];
  settings: TransformationSettings;
  setSettings: (s: TransformationSettings) => void;
}

export function TransformationPanel({ target, canvasApi, tropes, settings, setSettings }: Props) {
  const [runs, setRuns] = usePersistentState<TransformationRun[]>('storycanvas.transformationRuns', () => []);
  const [busy, setBusy] = useState(false);
  useEffect(() => setRuns(markInterrupted), [setRuns]);
  const update = (id: string, f: (r: TransformationRun) => TransformationRun) => setRuns((rs) => rs.map((r) => (r.id === id ? f(r) : r)));
  const set = (patch: Partial<TransformationSettings>) => setSettings({ ...settings, ...patch });

  async function run() {
    if (!target) return;
    const s = { ...settings };
    const id = uid('run');
    setRuns((rs) => [{ id, at: Date.now(), targetId: target.id, targetTitle: target.title, settings: s, steps: STEPS(), applied: {} }, ...rs]);
    let key = 'seed';
    setBusy(true);
    try {
      update(id, (r) => ({ ...r, steps: setStep(r.steps, 'seed', 'running') }));
      const seedTrope = await api.transformationMatchSeed(s);
      update(id, (r) => ({ ...r, seedTrope, steps: setStep(setStep(r.steps, 'seed', 'done'), 'extract', 'running') }));
      key = 'extract';
      const implicitConstraints = await api.transformationExtract(s, seedTrope);
      update(id, (r) => ({ ...r, implicitConstraints, steps: setStep(setStep(r.steps, 'extract', 'done'), 'expand', 'running') }));
      key = 'expand';
      const constraintChanges = await api.transformationExpand(s, implicitConstraints);
      update(id, (r) => ({ ...r, constraintChanges, steps: setStep(setStep(r.steps, 'expand', 'done'), 'generate', 'running') }));
      key = 'generate';
      const inspirations = await api.transformationGenerate(s, constraintChanges);
      update(id, (r) => ({ ...r, inspirations, steps: setStep(r.steps, 'generate', 'done') }));
    } catch (e) {
      update(id, (r) => ({ ...r, error: (e as Error).message, steps: setStep(r.steps, key, 'error') }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel">
      <p className="panel-intro">
        Pick a block, find the trope it leans on, and twist that trope's unspoken rules to get unexpected directions.
      </p>
      <TargetBanner block={target} label="Target block" hint="Click a block on the canvas to select it." />

      {/* transformation_settings_1 (instruction record) — human specify */}
      <fieldset className="settings" disabled={!target}>
        <label>
          Story context <span className="muted small">(from the target block, editable)</span>
          <textarea rows={3} value={settings.context} onChange={(e) => set({ context: e.target.value })} />
        </label>
        <label>
          Seed trope
          <select value={settings.seedTropeId ?? ''} onChange={(e) => set({ seedTropeId: e.target.value || null })}>
            <option value="">Auto-match from context</option>
            {tropes.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
        <div>
          <span className="label-text">Intensity of change</span>
          <div className="seg" role="radiogroup" aria-label="Intensity">
            {(['subtle', 'moderate', 'radical'] as const).map((k) => (
              <button key={k} type="button" className={settings.intensity === k ? 'on' : ''} onClick={() => set({ intensity: k })}>
                {k}
              </button>
            ))}
          </div>
        </div>
        <div className="grid2">
          <label>
            Inspirations
            <input type="number" min={1} max={5} value={settings.count} onChange={(e) => set({ count: Number(e.target.value) })} />
          </label>
          <label>
            Guidance <span className="muted small">(optional)</span>
            <input value={settings.guidance} placeholder="e.g. make the villain sympathetic" onChange={(e) => set({ guidance: e.target.value })} />
          </label>
        </div>
        <button className="primary" disabled={!target || busy || !settings.context.trim()} onClick={run}>
          {busy ? 'Working…' : runs.length ? 'Transform again' : 'Transform trope'}
        </button>
      </fieldset>

      <div className="runs">
        {runs.map((r, i) => {
          const runTarget = canvasApi.canvas.blocks.find((b) => b.id === r.targetId);
          return (
            <section key={r.id} className="run">
              <header className="run-head">
                <span>
                  Round {runs.length - i} · <strong>{r.targetTitle}</strong> · {r.settings.intensity}
                </span>
                <button className="ghost small" onClick={() => setRuns((rs) => rs.filter((x) => x.id !== r.id))} title="Remove this round">
                  ✕
                </button>
              </header>
              <StepList steps={r.steps} />
              {r.error && <p className="error">{r.error}</p>}
              {r.seedTrope && <TropeCard label="Seed trope" matched={r.seedTrope} />}
              {r.implicitConstraints && (
                <div className="constraints">
                  <div className="muted small">Implicit constraints → changes</div>
                  <ol>
                    {r.implicitConstraints.map((c, j) => (
                      <li key={j}>
                        <span>{c}</span>
                        {r.constraintChanges?.[j] && <div className="change">↳ {r.constraintChanges[j]}</div>}
                      </li>
                    ))}
                  </ol>
                  {r.constraintChanges && r.constraintChanges.length > r.implicitConstraints.length && (
                    <ul>
                      {r.constraintChanges.slice(r.implicitConstraints.length).map((c, j) => (
                        <li key={j} className="change">↳ {c}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
              {r.inspirations?.map((insp, j) => (
                <InspirationCard
                  key={j}
                  title={insp.title}
                  fields={[
                    { label: 'Changed constraint', value: insp.changedConstraint },
                    { label: 'Premise', value: insp.premise },
                  ]}
                  blockText={insp.blockText}
                  applied={r.applied[j]}
                  canApply={!!runTarget}
                  onApply={(text, mode) => {
                    if (!runTarget) return;
                    const rec = applyInspiration(canvasApi, runTarget, insp.title, text, mode);
                    update(r.id, (x) => ({ ...x, applied: { ...x.applied, [j]: rec } }));
                  }}
                  onRevert={() => {
                    const rec = r.applied[j];
                    if (rec) revertInspiration(canvasApi, rec);
                    update(r.id, (x) => {
                      const applied = { ...x.applied };
                      delete applied[j];
                      return { ...x, applied };
                    });
                  }}
                />
              ))}
              {!runTarget && r.inspirations && <p className="muted small">The target block of this round was deleted.</p>}
            </section>
          );
        })}
      </div>
    </div>
  );
}
