import type { EditOptions, Region, Session } from "../types";
import { RegionCanvas } from "./RegionCanvas";

/** P2.2 human specify: (r11: instruction) + (r12: regions)* + (r13: options record) for the selected images (r10). */
export function EditPanel(p: {
  session: Session;
  selected: string[];
  instruction: string;
  setInstruction: (s: string) => void;
  regions: Record<string, Region[]>;
  setRegions: (r: Record<string, Region[]>) => void;
  options: EditOptions;
  setOptions: (o: EditOptions) => void;
  busy: boolean;
  onApply: () => void;
}) {
  const { session, selected, options } = p;
  if (!selected.length)
    return (
      <section className="panel">
        <h2>2 · Edit</h2>
        <p className="muted">Select one or more images in the gallery. Selected images are edited together, so the change stays consistent across them.</p>
      </section>
    );
  const needRegions = options.scope === "regions" && !selected.some((id) => p.regions[id]?.length);
  return (
    <section className="panel">
      <h2>2 · Edit {selected.length} image{selected.length > 1 ? "s" : ""}</h2>
      <label className="field">
        Instruction
        <textarea rows={4} value={p.instruction} disabled={p.busy} onChange={(e) => p.setInstruction(e.target.value)} placeholder="What should change?" />
      </label>
      <div className="suggestions">
        {selected.map((id) =>
          session.suggestedPrompts[id] ? (
            <button key={id} className="link" disabled={p.busy} onClick={() => p.setInstruction(session.suggestedPrompts[id])}>
              use suggestion for {id}
            </button>
          ) : null,
        )}
      </div>

      <fieldset disabled={p.busy}>
        <legend>Options</legend>
        <div className="seg">
          {(["regions", "whole"] as const).map((s) => (
            <button key={s} className={options.scope === s ? "on" : ""} onClick={() => p.setOptions({ ...options, scope: s })}>
              {s === "regions" ? "Inside regions" : "Whole image"}
            </button>
          ))}
        </div>
        <div className="seg">
          {(["subtle", "moderate", "strong"] as const).map((s) => (
            <button key={s} className={options.strength === s ? "on" : ""} onClick={() => p.setOptions({ ...options, strength: s })}>
              {s}
            </button>
          ))}
        </div>
        <label className="check-label">
          <input type="checkbox" checked={options.preserveStyle} onChange={(e) => p.setOptions({ ...options, preserveStyle: e.target.checked })} />
          Preserve style
        </label>
      </fieldset>

      {options.scope === "regions" && <p className="muted">Drag on each image to mark regions. Images without regions are edited as a whole.</p>}
      <div className="region-list">
        {selected.map((id) => {
          const img = session.images.find((i) => i.id === id)!;
          return (
            <div key={id}>
              <small>{id}</small>
              <RegionCanvas
                svg={img.svg}
                regions={p.regions[id] ?? []}
                disabled={p.busy || options.scope === "whole"}
                onChange={(r) => p.setRegions({ ...p.regions, [id]: r })}
              />
            </div>
          );
        })}
      </div>
      <button className="primary wide" disabled={p.busy || !p.instruction.trim() || needRegions} onClick={p.onApply}>
        {p.busy ? (
          <>
            <span className="spin" /> Editing…
          </>
        ) : (
          "Apply edit"
        )}
      </button>
      {needRegions && <p className="muted">Draw at least one region, or switch to “Whole image”.</p>}
    </section>
  );
}
