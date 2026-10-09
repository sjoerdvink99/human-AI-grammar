// Process 2 — trope combination.
// (canvas_2 + trope_database_1) -[human select]-> target_block_1 -[human specify]-> combination_settings_1
// -[tool match]-> seed_trope_1 -[tool match]-> additive_trope_1 -[model_1 extract]-> trope_attributes_1
// -[model_1 generate]~-> combination_inspirations_1* -[human modify]-> canvas_2 (loop)
import { useEffect, useState } from 'react';
import type {
  CombinationInspiration,
  CombinationSettings,
  MatchedTrope,
  StoryBlock,
  Trope,
  TropeAttributes,
  TropeAttributesPair,
} from '../../shared/types.ts';
import { api } from '../api.ts';
import type { CanvasApi } from '../state/canvasStore.ts';
import { uid, usePersistentState } from '../state/usePersistentState.ts';
import { applyInspiration, revertInspiration } from '../state/applyInspiration.ts';
import { Collapsible, InspirationCard, StepList, TargetBanner, TropeCard, markInterrupted, setStep, type AppliedRecord, type StepState } from './common.tsx';

export interface CombinationRun {
  id: string;
  at: number;
  targetId: string;
  targetTitle: string;
  settings: CombinationSettings;
  steps: StepState[];
  seedTrope?: MatchedTrope;
  additiveTrope?: MatchedTrope;
  tropeAttributes?: TropeAttributesPair;
  inspirations?: CombinationInspiration[];
  applied: Record<number, AppliedRecord>;
  error?: string;
}

const STEPS = (): StepState[] => [
  { key: 'seed', label: '[tool match] → seed_trope', status: 'pending' },
  { key: 'additive', label: '[tool match] → additive_trope', status: 'pending' },
  { key: 'extract', label: '[model_1 extract] → trope_attributes', status: 'pending' },
  { key: 'generate', label: '[model_1 generate]~ → combination_inspirations*', status: 'pending' },
];

interface Props {
  target: StoryBlock | undefined;
  canvasApi: CanvasApi;
  tropes: Trope[];
  settings: CombinationSettings;
  setSettings: (s: CombinationSettings) => void;
}

export function CombinationPanel({ target, canvasApi, tropes, settings, setSettings }: Props) {
  const [runs, setRuns] = usePersistentState<CombinationRun[]>('storycanvas.combinationRuns', () => []);
  const [busy, setBusy] = useState(false);
  useEffect(() => setRuns(markInterrupted), [setRuns]);
  const update = (id: string, f: (r: CombinationRun) => CombinationRun) => setRuns((rs) => rs.map((r) => (r.id === id ? f(r) : r)));

  async function run() {
    if (!target) return;
    const s = { ...settings };
    const id = uid('run');
    setRuns((rs) => [{ id, at: Date.now(), targetId: target.id, targetTitle: target.title, settings: s, steps: STEPS(), applied: {} }, ...rs]);
    let key = 'seed';
    setBusy(true);
    try {
      update(id, (r) => ({ ...r, steps: setStep(r.steps, 'seed', 'running') }));
      const seedTrope = await api.combinationMatchSeed(s);
      update(id, (r) => ({ ...r, seedTrope, steps: setStep(setStep(r.steps, 'seed', 'done'), 'additive', 'running') }));
      key = 'additive';
      const additiveTrope = await api.combinationMatchAdditive(s, seedTrope);
      update(id, (r) => ({ ...r, additiveTrope, steps: setStep(setStep(r.steps, 'additive', 'done'), 'extract', 'running') }));
      key = 'extract';
      const tropeAttributes = await api.combinationExtract(s, seedTrope, additiveTrope);
      update(id, (r) => ({ ...r, tropeAttributes, steps: setStep(setStep(r.steps, 'extract', 'done'), 'generate', 'running') }));
      key = 'generate';
      const inspirations = await api.combinationGenerate(s, tropeAttributes);
      update(id, (r) => ({ ...r, inspirations, steps: setStep(r.steps, 'generate', 'done') }));
    } catch (e) {
      update(id, (r) => ({ ...r, error: (e as Error).message, steps: setStep(r.steps, key, 'error') }));
    } finally {
      setBusy(false);
    }
  }

  const set = (patch: Partial<CombinationSettings>) => setSettings({ ...settings, ...patch });

  return (
    <div className="panel">
      <p className="panel-intro">
        Pick a block on the canvas, then combine a trope that matches it with a second trope to get new directions.
      </p>
      <TargetBanner block={target} label="Target block" hint="Click a block on the canvas to select it." />

      {/* combination_settings_1 (instruction record) — human specify */}
      <fieldset className="settings" disabled={!target}>
        <label>
          Story context <span className="muted small">(from the target block, editable)</span>
          <textarea rows={3} value={settings.context} onChange={(e) => set({ context: e.target.value })} />
        </label>
        <div className="grid2">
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
          <label>
            Additive trope
            <select value={settings.additiveTropeId ?? ''} onChange={(e) => set({ additiveTropeId: e.target.value || null })}>
              <option value="">Choose by strategy</option>
              {tropes.filter((t) => t.id !== settings.seedTropeId).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        {!settings.additiveTropeId && (
          <div className="seg" role="radiogroup" aria-label="Additive strategy">
            {(['similar', 'contrasting', 'random'] as const).map((k) => (
              <button key={k} type="button" className={settings.additiveStrategy === k ? 'on' : ''} onClick={() => set({ additiveStrategy: k })}>
                {k}
              </button>
            ))}
          </div>
        )}
        <div className="grid2">
          <label>
            Inspirations
            <input type="number" min={1} max={5} value={settings.count} onChange={(e) => set({ count: Number(e.target.value) })} />
          </label>
          <label>
            Guidance <span className="muted small">(optional)</span>
            <input value={settings.guidance} placeholder="e.g. keep it melancholic" onChange={(e) => set({ guidance: e.target.value })} />
          </label>
        </div>
        <button className="primary" disabled={!target || busy || !settings.context.trim()} onClick={run}>
          {busy ? 'Working…' : runs.length ? 'Combine again' : 'Combine tropes'}
        </button>
      </fieldset>

      <div className="runs">
        {runs.map((r, i) => (
          <RunView key={r.id} run={r} index={runs.length - i} target={target} canvasApi={canvasApi} onUpdate={(f) => update(r.id, f)} onRemove={() => setRuns((rs) => rs.filter((x) => x.id !== r.id))} />
        ))}
      </div>
    </div>
  );
}

function AttributesView({ a }: { a: TropeAttributes }) {
  return (
    <div className="attrs">
      <strong>{a.tropeName}</strong>
      <dl>
        <dt>Roles</dt>
        <dd>{a.characterRoles.join(' · ')}</dd>
        <dt>Setting</dt>
        <dd>{a.setting}</dd>
        <dt>Conflict</dt>
        <dd>{a.conflict}</dd>
        <dt>Elements</dt>
        <dd>{a.keyElements.join(' · ')}</dd>
        <dt>Tone</dt>
        <dd>{a.tone}</dd>
      </dl>
    </div>
  );
}

function RunView({
  run,
  index,
  target,
  canvasApi,
  onUpdate,
  onRemove,
}: {
  run: CombinationRun;
  index: number;
  target: StoryBlock | undefined;
  canvasApi: CanvasApi;
  onUpdate: (f: (r: CombinationRun) => CombinationRun) => void;
  onRemove: () => void;
}) {
  const runTarget = canvasApi.canvas.blocks.find((b) => b.id === run.targetId);
  return (
    <section className="run">
      <header className="run-head">
        <span>
          Round {index} · <strong>{run.targetTitle}</strong>
        </span>
        <button className="ghost small" onClick={onRemove} title="Remove this round">
          ✕
        </button>
      </header>
      <StepList steps={run.steps} />
      {run.error && <p className="error">{run.error}</p>}
      {(run.seedTrope || run.additiveTrope) && (
        <div className="grid2">
          {run.seedTrope && <TropeCard label="Seed trope" matched={run.seedTrope} />}
          {run.additiveTrope && <TropeCard label="Additive trope" matched={run.additiveTrope} />}
        </div>
      )}
      {run.tropeAttributes && (
        <Collapsible title="Trope attributes">
          <div className="grid2">
            <AttributesView a={run.tropeAttributes.seed} />
            <AttributesView a={run.tropeAttributes.additive} />
          </div>
        </Collapsible>
      )}
      {run.inspirations?.map((insp, i) => (
        <InspirationCard
          key={i}
          title={insp.title}
          fields={[
            { label: 'Premise', value: insp.premise },
            { label: 'How they combine', value: insp.howTheyCombine },
          ]}
          blockText={insp.blockText}
          applied={run.applied[i]}
          canApply={!!runTarget}
          onApply={(text, mode) => {
            if (!runTarget) return;
            const rec = applyInspiration(canvasApi, runTarget, insp.title, text, mode);
            onUpdate((r) => ({ ...r, applied: { ...r.applied, [i]: rec } }));
          }}
          onRevert={() => {
            const rec = run.applied[i];
            if (rec) revertInspiration(canvasApi, rec);
            onUpdate((r) => {
              const applied = { ...r.applied };
              delete applied[i];
              return { ...r, applied };
            });
          }}
        />
      ))}
      {!runTarget && run.inspirations && <p className="muted small">The target block of this round was deleted.</p>}
      {target && target.id !== run.targetId && run.inspirations && runTarget && (
        <p className="muted small">Applying writes to “{run.targetTitle}”, this round's target.</p>
      )}
    </section>
  );
}
