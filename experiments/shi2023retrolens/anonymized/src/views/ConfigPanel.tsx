// Process 6: (r5_2) + (r6_1 genConfig) -> [human modify] -> (r6_2 genConfig)
import { DETAIL_LEVELS, type GenConfig } from "../shared/types";

export function ConfigPanel({ config, onChange, disabled }: { config: GenConfig; onChange: (c: GenConfig) => void; disabled?: boolean }) {
  const set = <K extends keyof GenConfig>(k: K, v: GenConfig[K]) => onChange({ ...config, [k]: v });
  return (
    <fieldset className="config" disabled={disabled}>
      <legend>Generation settings</legend>
      <label>
        Candidates
        <input type="number" min={1} max={5} value={config.candidateCount} onChange={(e) => set("candidateCount", Math.max(1, Math.min(5, Number(e.target.value) || 1)))} />
      </label>
      <div className="field" role="group">
        Detail
        <span className="segmented">
          {DETAIL_LEVELS.map((d) => (
            <button key={d} type="button" className={config.detail === d ? "on" : ""} onClick={() => set("detail", d)}>
              {d}
            </button>
          ))}
        </span>
      </div>
      <div className="field" role="group">
        Direction
        <span className="segmented">
          {(["TB", "LR"] as const).map((d) => (
            <button key={d} type="button" className={config.direction === d ? "on" : ""} onClick={() => set("direction", d)}>
              {d === "TB" ? "top → bottom" : "left → right"}
            </button>
          ))}
        </span>
      </div>
      <label className="stack">
        Focus (optional)
        <textarea rows={2} maxLength={300} value={config.focus} placeholder="e.g. show error handling explicitly; collapse logging" onChange={(e) => set("focus", e.target.value)} />
      </label>
    </fieldset>
  );
}
