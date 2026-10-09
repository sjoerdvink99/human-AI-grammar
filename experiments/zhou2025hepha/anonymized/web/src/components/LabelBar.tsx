// [human assign] → r9: label buttons (keys 1–9, 0 clears) for the current selection, plus grid filters.
import { useEffect } from "react";
import type { Filter } from "./ImageGrid.tsx";

interface Props {
  vocabulary: string[];
  colors: Record<string, string>;
  selected: number;
  enabled: boolean;
  onAssign: (label: string | null) => void;
  onClear: () => void;
  filter: Filter;
  setFilter: (f: Filter) => void;
  suggestionCount: number;
}

export default function LabelBar({ vocabulary, colors, selected, enabled, onAssign, onClear, filter, setFilter, suggestionCount }: Props) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, select")) return;
      if (!enabled || !selected) return;
      if (e.key === "0" || e.key === "Backspace") onAssign(null);
      const n = Number(e.key);
      if (n >= 1 && n <= vocabulary.length) onAssign(vocabulary[n - 1]);
      if (e.key === "Escape") onClear();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [vocabulary, enabled, selected, onAssign, onClear]);

  return (
    <div className="labelbar">
      <div className="assign">
        <span className="count">{selected ? `${selected} selected` : "Select images (click, shift, ⌘, or drag)"}</span>
        {vocabulary.map((l, i) => (
          <button key={l} disabled={!enabled || !selected} style={{ background: colors[l] }} className="label-btn" onClick={() => onAssign(l)}>
            <kbd>{i + 1}</kbd> {l}
          </button>
        ))}
        <button disabled={!enabled || !selected} onClick={() => onAssign(null)} title="remove your label">
          <kbd>0</kbd> unlabel
        </button>
      </div>
      <div className="filters">
        <select value={filter} onChange={(e) => setFilter(e.target.value as Filter)}>
          <option value="all">All images</option>
          <option value="suggested">Suggested to review ({suggestionCount})</option>
          <option value="unlabelled">Not labelled by you</option>
          <option value="uncovered">No rule applies</option>
          <option value="mismatch">Rules disagree with label</option>
          {vocabulary.map((l) => (
            <option key={l} value={`label:${l}`}>
              Rules say “{l}”
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
