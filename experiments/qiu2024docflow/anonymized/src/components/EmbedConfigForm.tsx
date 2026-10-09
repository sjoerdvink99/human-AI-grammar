import type { EmbedConfig } from "../lib/types";
import { DEFAULT_AXES } from "../lib/defaults";

/** Process 1, [human specify]: r3 embedding config. */
export function EmbedConfigForm({ config, onChange }: { config: EmbedConfig; onChange: (c: EmbedConfig) => void }) {
  return (
    <div className="stack">
      <label>
        Embedding model (model_1){" "}
        <select value={config.model} onChange={(e) => onChange({ ...config, model: e.target.value })}>
          <option value="haiku">haiku (fast)</option>
          <option value="sonnet">sonnet</option>
          <option value="opus">opus (slow)</option>
        </select>
      </label>
      <label>
        Semantic axes, one per line ({config.axes.length})
        <textarea
          rows={6}
          value={config.axes.join("\n")}
          onChange={(e) => onChange({ ...config, axes: e.target.value.split("\n") })}
          onBlur={() => onChange({ ...config, axes: config.axes.map((a) => a.trim()).filter(Boolean) })}
        />
      </label>
      <div className="row">
        <label>
          Batch size{" "}
          <input type="number" min={1} max={50} value={config.batchSize} onChange={(e) => onChange({ ...config, batchSize: Number(e.target.value) })} style={{ width: 60 }} />
        </label>
        <button className="link" onClick={() => onChange({ ...config, axes: DEFAULT_AXES })}>
          Reset axes
        </button>
      </div>
    </div>
  );
}
