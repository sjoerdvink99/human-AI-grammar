import { BUDGETS, ROOM_TYPES, STYLES, type Controls } from "../../shared/types.ts";

interface Props {
  requirements: string;
  controls: Controls;
  preferredPrompts: string[];
  onRequirements: (s: string) => void;
  onControls: (c: Controls) => void;
  onGenerate: () => void;
  canGenerate: boolean;
  busy: boolean;
  phase: "idle" | "expanding" | "generating";
  roundCount: number;
  error: string | null;
}

/** requirements (instruction language) + controls (instruction record) + preferred_prompts (read-only, derived). */
export default function BriefPanel(p: Props) {
  const set = <K extends keyof Controls>(k: K, v: Controls[K]) => p.onControls({ ...p.controls, [k]: v });
  const c = p.controls;
  const label =
    p.phase === "expanding"
      ? "Expanding design directions…"
      : p.phase === "generating"
        ? "Generating designs…"
        : p.roundCount === 0
          ? "Generate designs"
          : `Generate round ${p.roundCount + 1}`;

  return (
    <div className="panel">
      <div className="panel-head">
        <h2>Brief</h2>
        {p.roundCount > 0 && <span className="muted">edits apply to the next round</span>}
      </div>

      <label className="field">
        <span>Requirements</span>
        <textarea
          rows={4}
          value={p.requirements}
          placeholder="e.g. Space for a reading nook, keep the radiator, child-friendly materials, more storage…"
          onChange={(e) => p.onRequirements(e.target.value)}
        />
      </label>

      <div className="grid2">
        <label className="field">
          <span>Room type</span>
          <select value={c.roomType} onChange={(e) => set("roomType", e.target.value as Controls["roomType"])}>
            {ROOM_TYPES.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Style</span>
          <select value={c.style} onChange={(e) => set("style", e.target.value as Controls["style"])}>
            {STYLES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Palette</span>
          <input value={c.palette} maxLength={120} onChange={(e) => set("palette", e.target.value)} />
        </label>
        <label className="field">
          <span>Mood</span>
          <input value={c.mood} maxLength={80} onChange={(e) => set("mood", e.target.value)} />
        </label>
      </div>

      <div className="field">
        <span>Budget</span>
        <div className="seg">
          {BUDGETS.map((b) => (
            <button key={b} className={c.budget === b ? "on" : ""} onClick={() => set("budget", b)}>
              {b}
            </button>
          ))}
        </div>
      </div>

      <Slider label="Keep room structure" left="loose" right="exact" value={c.structureFidelity} onChange={(v) => set("structureFidelity", v)} />
      <Slider label="Novelty vs. preferences" left="refine likes" right="explore" value={c.novelty} onChange={(v) => set("novelty", v)} />

      <label className="field inline">
        <span>Designs per round</span>
        <input
          type="number"
          min={1}
          max={6}
          value={c.numDesigns}
          onChange={(e) => set("numDesigns", Math.max(1, Math.min(6, Number(e.target.value) || 1)))}
        />
      </label>

      <div className="field">
        <span>Preferred prompts {p.preferredPrompts.length > 0 && <em>({p.preferredPrompts.length})</em>}</span>
        {p.preferredPrompts.length === 0 ? (
          <div className="muted small">Like ♥ or bookmark ★ designs to add their prompts here.</div>
        ) : (
          <ul className="prefs">
            {p.preferredPrompts.map((t, i) => (
              <li key={i}>{t}</li>
            ))}
          </ul>
        )}
      </div>

      <button className="primary" disabled={!p.canGenerate} onClick={p.onGenerate}>
        {p.busy && <span className="spinner light" />} {label}
      </button>
      {!p.canGenerate && !p.busy && <div className="muted small center">Upload a room and wait for the analysis first.</div>}
      {p.error && <div className="error">{p.error}</div>}
    </div>
  );
}

function Slider(p: { label: string; left: string; right: string; value: number; onChange: (v: number) => void }) {
  return (
    <label className="field">
      <span>{p.label}</span>
      <input type="range" min={0} max={1} step={0.05} value={p.value} onChange={(e) => p.onChange(Number(e.target.value))} />
      <div className="range-ends">
        <span>{p.left}</span>
        <span>{p.right}</span>
      </div>
    </label>
  );
}
