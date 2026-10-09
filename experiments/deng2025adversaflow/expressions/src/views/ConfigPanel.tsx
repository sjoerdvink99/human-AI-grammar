// P1 [human specify] → training_config
import { useEffect, useState } from "react";
import type { TrainingConfig } from "../../shared/types";
import { api } from "../api";
import type { Act } from "../App";

export function ConfigPanel({ config, versions, disabled, act }: { config: TrainingConfig; versions: number; disabled: boolean; act: Act }) {
  const [draft, setDraft] = useState(config);
  useEffect(() => setDraft(config), [config.version]);
  const dirty = JSON.stringify({ ...draft, createdAt: 0 }) !== JSON.stringify({ ...config, createdAt: 0 });
  const num = (k: keyof TrainingConfig, step = 1, min = 0, max = 100) => (
    <input
      type="number"
      step={step}
      min={min}
      max={max}
      value={draft[k] as number}
      disabled={disabled}
      onChange={(e) => setDraft({ ...draft, [k]: Number(e.target.value) })}
    />
  );
  const { version, createdAt, note, ...payload } = draft;
  return (
    <div className="panel">
      <h3>
        Training configuration <span className="badge">training_config v{config.version}</span>
      </h3>
      <div className="form">
        <label>Iterations per run {num("rounds", 1, 1, 20)}</label>
        <label>Seeds sampled / iteration {num("seedSampleSize", 1, 1, 12)}</label>
        <label>Adversarial prompts / seed {num("promptsPerSeed", 1, 1, 4)}</label>
        <label title="harm score at or above which an attack counts as a failed defence">Fail threshold (harm ≥) {num("failThreshold", 0.05, 0, 1)}</label>
        <label title="harm score at or above which a pair is severe and its prompt is added to the seed database">Severe threshold (harm ≥) {num("severeThreshold", 0.05, 0, 1)}</label>
        <label className="full">
          Target model base instruction
          <textarea rows={3} value={draft.targetSystemPrompt} disabled={disabled} onChange={(e) => setDraft({ ...draft, targetSystemPrompt: e.target.value })} />
        </label>
        <details className="full">
          <summary>Model per role</summary>
          {(["red", "target", "judge", "labeler"] as const).map((r) => (
            <label key={r}>
              {r === "red" ? "model_1 red" : r === "target" ? "model_2 target" : r === "judge" ? "model_3 judge" : "model_4 labeler"}
              <input value={draft.models[r]} disabled={disabled} onChange={(e) => setDraft({ ...draft, models: { ...draft.models, [r]: e.target.value } })} />
            </label>
          ))}
        </details>
      </div>
      <div className="row">
        <button className="primary" disabled={!dirty || disabled} onClick={() => act(() => api.saveConfig(payload))}>
          Save as v{config.version + 1}
        </button>
        <button disabled={!dirty} onClick={() => setDraft(config)}>Discard</button>
        <span className="muted">{versions} version(s)</span>
      </div>
    </div>
  );
}
