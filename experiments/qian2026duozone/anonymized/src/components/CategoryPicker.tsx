// [human select] r3 + r4 -> (r6: selection categorical)*: choose the furniture categories to consider.
import { assetRecords } from "../../shared/catalog";
import { CATEGORIES, type Category } from "../../shared/types";

export function CategoryPicker({ value, onChange }: { value: Category[]; onChange: (v: Category[]) => void }) {
  return (
    <div className="chips">
      {CATEGORIES.map((c) => {
        const on = value.includes(c);
        const n = assetRecords.filter((a) => a.category === c).length;
        return (
          <button key={c} type="button" className={`chip ${on ? "on" : ""}`} onClick={() => onChange(on ? value.filter((v) => v !== c) : [...value, c])}>
            {c} <span className="muted">{n}</span>
          </button>
        );
      })}
    </div>
  );
}
