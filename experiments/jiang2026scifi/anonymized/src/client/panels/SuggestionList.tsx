// r8* / r12*: generated suggestions under human review. Accepting = [human modify] of r1,
// which closes the loop back to the map + table + selection + request state.
import { useEffect, useState } from "react";
import type { Suggestion } from "../../shared/types";

interface Props {
  suggestions: Suggestion[];
  onCommit: (accepted: Suggestion[]) => void;
  onPreview: (pending: Suggestion[]) => void;
}

interface Item extends Suggestion {
  keep: boolean;
}

export function SuggestionList({ suggestions, onCommit, onPreview }: Props) {
  const [items, setItems] = useState<Item[]>([]);
  useEffect(() => setItems(suggestions.map((s) => ({ ...s, keep: true }))), [suggestions]);
  useEffect(() => onPreview(items.filter((i) => i.keep)), [items]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (i: number, patch: Partial<Item>) => setItems(items.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  const kept = items.filter((i) => i.keep);

  if (suggestions.length === 0) return <p className="hint">The model returned no new suggestions (duplicates are removed).</p>;

  return (
    <div className="suggestions">
      {items.map((s, i) => (
        <div key={i} className={`card ${s.keep ? "" : "rejected"}`}>
          <div className="row">
            <input type="checkbox" checked={s.keep} onChange={(e) => set(i, { keep: e.target.checked })} title="Keep" />
            <input className="grow strong" value={s.label} onChange={(e) => set(i, { label: e.target.value })} />
          </div>
          <textarea rows={2} value={s.description} onChange={(e) => set(i, { description: e.target.value })} />
          {s.columns.length > 0 && (
            <div className="chips">
              {s.columns.map((c) => (
                <span key={c} className="chip on static">
                  {c}
                </span>
              ))}
            </div>
          )}
          <div className="small rationale">{s.rationale}</div>
        </div>
      ))}
      <div className="row">
        <button className="primary" disabled={kept.length === 0} onClick={() => onCommit(kept.filter((k) => k.label.trim()))}>
          Add {kept.length} to map
        </button>
        <button onClick={() => onCommit([])}>Discard all</button>
      </div>
    </div>
  );
}
