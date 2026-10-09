// [human specify] -> slide_settings_1 (instruction record)
import type { SlideSettings } from "../types";

export const DEFAULT_SETTINGS: SlideSettings = {
  audience: "general", maxBullets: 4, maxWordsPerBullet: 14, includeCode: false, includeOutputs: true, theme: "light",
};

export function SlideSettingsForm({ value, onChange }: { value: SlideSettings; onChange: (s: SlideSettings) => void }) {
  const set = <K extends keyof SlideSettings>(k: K, v: SlideSettings[K]) => onChange({ ...value, [k]: v });
  return (
    <div className="settings">
      <label>Audience
        <div className="seg">
          {(["technical", "general", "executive"] as const).map((a) => (
            <button key={a} className={value.audience === a ? "on" : ""} onClick={() => set("audience", a)}>{a}</button>
          ))}
        </div>
      </label>
      <label>Max bullets <b>{value.maxBullets}</b>
        <input type="range" min={1} max={8} value={value.maxBullets} onChange={(e) => set("maxBullets", +e.target.value)} />
      </label>
      <label>Words per bullet <b>{value.maxWordsPerBullet}</b>
        <input type="range" min={5} max={30} value={value.maxWordsPerBullet} onChange={(e) => set("maxWordsPerBullet", +e.target.value)} />
      </label>
      <label className="check"><input type="checkbox" checked={value.includeOutputs} onChange={(e) => set("includeOutputs", e.target.checked)} /> Include outputs (figures, tables)</label>
      <label className="check"><input type="checkbox" checked={value.includeCode} onChange={(e) => set("includeCode", e.target.checked)} /> Include code snippet</label>
      <label>Theme
        <select value={value.theme} onChange={(e) => set("theme", e.target.value as SlideSettings["theme"])}>
          <option value="light">Light</option><option value="dark">Dark</option><option value="academic">Academic</option>
        </select>
      </label>
    </div>
  );
}
