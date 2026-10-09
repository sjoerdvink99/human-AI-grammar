// (model_choice: instruction categorical) + (analysis_settings: instruction record)
import { MODEL_CHOICES, type AnalysisSettings, type ModelChoice } from "../types";

interface Props {
  model: ModelChoice;
  onModel: (m: ModelChoice) => void;
  settings: AnalysisSettings;
  onSettings: (s: AnalysisSettings) => void;
  disabled?: boolean;
}

export function ModelSettings({ model, onModel, settings, onSettings, disabled }: Props) {
  return (
    <fieldset className="settings" disabled={disabled}>
      <label>Model</label>
      <div className="segmented">
        {MODEL_CHOICES.map((m) => (
          <button key={m} className={m === model ? "active" : ""} onClick={() => onModel(m)}>
            {m}
          </button>
        ))}
      </div>
      <label>
        Top-k words per prompt <b>{settings.topK}</b>
        <input type="range" min={3} max={25} value={settings.topK} onChange={(e) => onSettings({ ...settings, topK: +e.target.value })} />
      </label>
      <label>
        Clusters <b>{settings.numClusters}</b>
        <input type="range" min={1} max={10} value={settings.numClusters} onChange={(e) => onSettings({ ...settings, numClusters: +e.target.value })} />
      </label>
      <label>Similarity</label>
      <div className="segmented">
        {(["cosine", "jaccard"] as const).map((s) => (
          <button key={s} className={s === settings.similarity ? "active" : ""} onClick={() => onSettings({ ...settings, similarity: s })}>
            {s}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
