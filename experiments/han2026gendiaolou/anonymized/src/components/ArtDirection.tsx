// r10 — art direction (instruction record): edited as a form.
import type { ArtDirection } from "../../shared/types";

export function ArtDirectionEditor({ value, onChange }: { value: ArtDirection; onChange: (v: ArtDirection) => void }) {
  const set = (patch: Partial<ArtDirection>) => onChange({ ...value, ...patch });
  return (
    <div className="panel art">
      <div className="panel-head">
        <h2>Art direction</h2>
        <span className="muted">Used by every illustration prompt</span>
      </div>
      <label>
        Style
        <input value={value.style} onChange={(e) => set({ style: e.target.value })} />
      </label>
      <label>
        Mood
        <input value={value.mood} onChange={(e) => set({ mood: e.target.value })} />
      </label>
      <div>
        <div className="label">Palette</div>
        <div className="row wrap">
          {value.palette.map((c, i) => (
            <span key={i} className="swatch-edit">
              <input type="color" value={c} onChange={(e) => set({ palette: value.palette.map((x, j) => (j === i ? e.target.value : x)) })} />
              <button className="ghost small" onClick={() => set({ palette: value.palette.filter((_, j) => j !== i) })}>×</button>
            </span>
          ))}
          <button className="ghost small" onClick={() => set({ palette: [...value.palette, "#888888"] })}>+ colour</button>
        </div>
      </div>
      <div>
        <div className="label">Characters</div>
        {value.characters.map((c, i) => (
          <div key={i} className="character-row">
            <input
              placeholder="Name"
              value={c.name}
              onChange={(e) => set({ characters: value.characters.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })}
            />
            <input
              className="grow"
              placeholder="Appearance"
              value={c.appearance}
              onChange={(e) => set({ characters: value.characters.map((x, j) => (j === i ? { ...x, appearance: e.target.value } : x)) })}
            />
            <button className="ghost small" onClick={() => set({ characters: value.characters.filter((_, j) => j !== i) })}>×</button>
          </div>
        ))}
        <button className="ghost small" onClick={() => set({ characters: [...value.characters, { name: "", appearance: "" }] })}>
          + character
        </button>
      </div>
    </div>
  );
}
