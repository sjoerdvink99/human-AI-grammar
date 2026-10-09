import { APPS } from "../../../shared/catalog";
import type { LayoutConstraints } from "../../../shared/types";

/** layout_constraints_1: instruction record editor. */
export function ConstraintsEditor({ value, onChange }: { value: LayoutConstraints; onChange: (c: LayoutConstraints) => void }) {
  const set = <K extends keyof LayoutConstraints>(k: K, v: LayoutConstraints[K]) => onChange({ ...value, [k]: v });
  const cycle = (id: string) => {
    // none → pinned → excluded → none
    if (value.pinnedApps.includes(id))
      onChange({ ...value, pinnedApps: value.pinnedApps.filter((a) => a !== id), excludedApps: [...value.excludedApps, id] });
    else if (value.excludedApps.includes(id)) set("excludedApps", value.excludedApps.filter((a) => a !== id));
    else set("pinnedApps", [...value.pinnedApps, id]);
  };
  return (
    <div className="constraints">
      <label>
        Max apps <input type="number" min={1} max={8} value={value.maxApps} onChange={(e) => set("maxApps", Math.max(1, Math.min(8, +e.target.value || 1)))} />
      </label>
      <label>
        Min zone width <input type="range" min={0.05} max={0.4} step={0.01} value={value.minZoneWidth} onChange={(e) => set("minZoneWidth", +e.target.value)} />
        <span>{Math.round(value.minZoneWidth * 100)}%</span>
      </label>
      <label>
        Min zone height <input type="range" min={0.05} max={0.5} step={0.01} value={value.minZoneHeight} onChange={(e) => set("minZoneHeight", +e.target.value)} />
        <span>{Math.round(value.minZoneHeight * 100)}%</span>
      </label>
      <label>
        Window gap <input type="range" min={0} max={0.03} step={0.002} value={value.gap} onChange={(e) => set("gap", +e.target.value)} />
        <span>{(value.gap * 100).toFixed(1)}%</span>
      </label>
      <div className="app-chips">
        <small>Click an app to cycle: pinned 📌 → excluded 🚫 → neutral</small>
        {APPS.map((a) => {
          const state = value.pinnedApps.includes(a.id) ? "pinned" : value.excludedApps.includes(a.id) ? "excluded" : "";
          return (
            <button key={a.id} className={`chip ${state}`} onClick={() => cycle(a.id)} style={{ ["--app" as string]: a.color }}>
              {state === "pinned" ? "📌 " : state === "excluded" ? "🚫 " : ""}{a.name}
            </button>
          );
        })}
      </div>
    </div>
  );
}
