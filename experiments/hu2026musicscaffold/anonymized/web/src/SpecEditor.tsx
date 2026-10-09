// human modify on r3: direct editing of the sound spec record.
import { useState } from "react";
import { SOUND_CATEGORIES, SPEC_SCALES, type SoundSpec, type SpecScale } from "../../shared/types.ts";

const SCALE_ENDS: Record<SpecScale, [string, string]> = {
  brightness: ["dark", "bright"],
  warmth: ["thin", "full"],
  attack: ["instant", "slow"],
  release: ["short", "long"],
  movement: ["static", "moving"],
  noisiness: ["tonal", "noisy"],
};

export function SpecEditor({
  spec,
  base,
  disabled,
  onChange,
}: {
  spec: SoundSpec;
  base?: SoundSpec;
  disabled: boolean;
  onChange: (s: SoundSpec) => void;
}) {
  const [tagDraft, setTagDraft] = useState("");
  const set = <K extends keyof SoundSpec>(k: K, v: SoundSpec[K]) => onChange({ ...spec, [k]: v });
  const changed = (k: keyof SoundSpec) => base && JSON.stringify(base[k]) !== JSON.stringify(spec[k]);

  return (
    <fieldset className="spec" disabled={disabled}>
      <label className={changed("name") ? "changed" : ""}>
        Name
        <input value={spec.name} onChange={(e) => set("name", e.target.value)} />
      </label>
      <div className="seg-label">Category</div>
      <div className={`segmented ${changed("category") ? "changed" : ""}`}>
        {SOUND_CATEGORIES.map((c) => (
          <button key={c} className={c === spec.category ? "on" : ""} onClick={() => set("category", c)} type="button">
            {c}
          </button>
        ))}
      </div>
      <div className="two">
        <label className={changed("note") ? "changed" : ""}>
          Note
          <input value={spec.note} onChange={(e) => set("note", e.target.value)} placeholder="C3" />
        </label>
        <label className={changed("duration") ? "changed" : ""}>
          Hold (s)
          <input type="number" min={0.05} max={6} step={0.05} value={spec.duration} onChange={(e) => set("duration", Number(e.target.value))} />
        </label>
      </div>
      {SPEC_SCALES.map((k) => (
        <div key={k} className={`scale ${changed(k) ? "changed" : ""}`}>
          <div className="scale-head">
            <span className="cap">{k}</span>
            <span className="val">{spec[k].toFixed(2)}</span>
          </div>
          <div className="scale-row">
            <small>{SCALE_ENDS[k][0]}</small>
            <input type="range" min={0} max={1} step={0.01} value={spec[k]} onChange={(e) => set(k, Number(e.target.value))} />
            <small>{SCALE_ENDS[k][1]}</small>
          </div>
          {base && changed(k) && <div className="was">was {base[k].toFixed(2)}</div>}
        </div>
      ))}
      <div className="seg-label">Character</div>
      <div className={`tags ${changed("tags") ? "changed" : ""}`}>
        {spec.tags.map((t) => (
          <span key={t} className="tag">
            {t}
            <button type="button" onClick={() => set("tags", spec.tags.filter((x) => x !== t))}>
              ×
            </button>
          </span>
        ))}
        <input
          className="tag-input"
          value={tagDraft}
          placeholder="+ tag"
          onChange={(e) => setTagDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && tagDraft.trim()) {
              set("tags", [...spec.tags, tagDraft.trim().toLowerCase()].slice(0, 8));
              setTagDraft("");
            }
          }}
        />
      </div>
      <label className={changed("notes") ? "changed" : ""}>
        Notes
        <textarea rows={2} value={spec.notes} onChange={(e) => set("notes", e.target.value)} />
      </label>
    </fieldset>
  );
}
