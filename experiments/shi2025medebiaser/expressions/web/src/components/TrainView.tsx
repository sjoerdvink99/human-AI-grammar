// Process 1, second half: [human_1 select] model_choice_1, [human_1 specify] training_config_1,
// [tool decompose] splits, [tool train] classifier_1.
import { useEffect, useState } from 'react';
import { MODEL_CHOICES, MODEL_DESCRIPTIONS, type ModelChoice, type TrainingConfig } from '../../../shared/types.ts';
import { api } from '../api.ts';
import type { Ctx } from '../App.tsx';
import { LossChart } from './Charts.tsx';

const FIELDS: { key: keyof TrainingConfig; label: string; step: number; help: string }[] = [
  { key: 'epochs', label: 'Epochs', step: 1, help: 'passes over the training split' },
  { key: 'learningRate', label: 'Learning rate', step: 0.001, help: 'Adam step size' },
  { key: 'batchSize', label: 'Batch size', step: 1, help: 'images per update' },
  { key: 'trainFraction', label: 'Training fraction', step: 0.05, help: 'share of images used for training' },
  { key: 'valFraction', label: 'Validation fraction', step: 0.05, help: 'used to pick the best epoch; the rest is the test split' },
  { key: 'seed', label: 'Seed', step: 1, help: 'controls the split, initialisation and shuffling' },
  { key: 'threshold', label: 'Decision threshold', step: 0.05, help: 'probability at which a label is assigned' },
  { key: 'attentionWeight', label: 'Attention-loss weight λ', step: 0.5, help: 'how strongly masks constrain where evidence may appear (refinement only)' },
];

export function TrainView({ ctx, onTrained }: { ctx: Ctx; onTrained: () => void }) {
  const { state } = ctx;
  const [config, setConfig] = useState<TrainingConfig>(state.trainingConfig);
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    if (!dirty) setConfig(state.trainingConfig);
  }, [state.trainingConfig]);

  async function chooseModel(m: ModelChoice) {
    try {
      await api('/model-choice', { method: 'PUT', json: { modelChoice: m } });
      await ctx.refresh();
    } catch (e) {
      ctx.setError(String(e));
    }
  }

  async function saveConfig(): Promise<boolean> {
    try {
      await api('/training-config', { method: 'PUT', json: { trainingConfig: config } });
      setDirty(false);
      await ctx.refresh();
      return true;
    } catch (e) {
      ctx.setError(e instanceof Error ? e.message : String(e));
      return false;
    }
  }

  async function train() {
    if (dirty && !(await saveConfig())) return;
    if (state.classifiers.length && !confirm('Training a new base classifier re-splits the data and starts a new analysis round. Continue?')) return;
    const job = await ctx.startJob('/train');
    if (job?.status === 'done') onTrained();
  }

  const testFraction = 1 - config.trainFraction - config.valFraction;
  const current = state.classifiers.find((c) => c.id === state.currentClassifierId);

  return (
    <div className="view">
      <section className="panel">
        <h2>Choose a model <span className="muted">human_1 select → model choice</span></h2>
        <div className="row wrap">
          {MODEL_CHOICES.map((m) => (
            <button key={m} className={`model-card ${state.modelChoice === m ? 'selected' : ''}`} onClick={() => chooseModel(m)} disabled={ctx.role !== 'human_1'}>
              <strong>{MODEL_DESCRIPTIONS[m].title}</strong>
              <span>{MODEL_DESCRIPTIONS[m].text}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="panel">
        <h2>Training configuration <span className="muted">human_1 specify → training config</span></h2>
        <div className="form-grid">
          {FIELDS.map((f) => (
            <label key={f.key} title={f.help}>
              <span>{f.label}</span>
              <input
                type="number"
                step={f.step}
                value={config[f.key] as number}
                disabled={ctx.role !== 'human_1'}
                onChange={(e) => {
                  setConfig({ ...config, [f.key]: Number(e.target.value) });
                  setDirty(true);
                }}
              />
              <small className="muted">{f.help}</small>
            </label>
          ))}
          <label title="Retraining with masks either fine-tunes the current classifier or trains a new one from scratch">
            <span>Refinement starts from</span>
            <select
              value={config.refineFrom}
              disabled={ctx.role !== 'human_1'}
              onChange={(e) => {
                setConfig({ ...config, refineFrom: e.target.value as TrainingConfig['refineFrom'] });
                setDirty(true);
              }}
            >
              <option value="current">current classifier (fine-tune)</option>
              <option value="scratch">scratch</option>
            </select>
            <small className="muted">used when retraining with masks</small>
          </label>
        </div>
        <p className={testFraction < 0.05 ? 'error-text' : 'muted'}>
          Split: {(config.trainFraction * 100).toFixed(0)}% train · {(config.valFraction * 100).toFixed(0)}% validation · {(testFraction * 100).toFixed(0)}% test
        </p>
        <div className="row">
          <button onClick={saveConfig} disabled={!dirty || ctx.role !== 'human_1'}>Save configuration</button>
          <button className="primary" onClick={train} disabled={!state.modelChoice || ctx.busy || ctx.role !== 'human_1'}>
            Split data & train classifier
          </button>
          {!state.modelChoice && <span className="muted">Choose a model first.</span>}
          {ctx.role !== 'human_1' && <span className="muted">Switch to the domain expert to train.</span>}
        </div>
      </section>

      {state.split && (
        <section className="panel">
          <h2>Splits & classifiers</h2>
          <p>
            Training {state.split.train.length} · validation {state.split.val.length} · test {state.split.test.length} images
          </p>
          {current && (
            <div className="row wrap top">
              <div>
                <h3>Current classifier v{current.version} <span className="muted">{current.arch}</span></h3>
                <LossChart history={current.history} />
              </div>
              <table className="table compact">
                <thead><tr><th>version</th><th>model</th><th>source</th><th>masks</th><th>best epoch</th><th>val loss</th></tr></thead>
                <tbody>
                  {state.classifiers.map((c) => (
                    <tr key={c.id} className={c.id === state.currentClassifierId ? 'current' : ''}>
                      <td>v{c.version}{c.id === state.currentClassifierId ? ' ★' : ''}</td>
                      <td>{c.arch}</td>
                      <td>{c.source}</td>
                      <td>{c.maskCount}</td>
                      <td>{c.bestEpoch}</td>
                      <td>{c.history[c.bestEpoch - 1]?.valLoss.toFixed(3)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
