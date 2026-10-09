// human select → style_1 (selection categorical)
import { STYLES } from "../domain/styles";
import type { StyleId } from "../domain/types";

export function StylePicker({ value, onChange, disabled }: { value: StyleId | null; onChange(s: StyleId): void; disabled: boolean }) {
  return (
    <div className="style-grid" role="radiogroup">
      {STYLES.map((s) => (
        <button
          key={s.id}
          role="radio"
          aria-checked={value === s.id}
          className={`style-card ${value === s.id ? "selected" : ""}`}
          onClick={() => onChange(s.id)}
          disabled={disabled}
          title={s.template}
        >
          <span className="swatches">
            {s.swatch.map((c) => <i key={c} style={{ background: c }} />)}
          </span>
          {s.label}
        </button>
      ))}
    </div>
  );
}
