// r2* listed with checkboxes; P2 [human select] r2 -> r3 (which highlights to explore).
import type { Highlight } from "../../shared/types.ts";

interface Props {
  highlights: Highlight[];
  checked: Set<string>;
  onToggle: (id: string) => void;
  onRemove: (id: string) => void;
  onExplore: () => void;
  busy: boolean;
}

export function HighlightList({ highlights, checked, onToggle, onRemove, onExplore, busy }: Props) {
  const n = highlights.filter((h) => checked.has(h.id)).length;
  return (
    <div className="highlights">
      <div className="section-head">
        <h3>Highlights</h3>
        <button className="primary" disabled={!n || busy} onClick={onExplore}>
          {busy ? "Exploring…" : `Explore ${n || ""} selected`}
        </button>
      </div>
      {highlights.length === 0 && <p className="muted">Select text in the document and click “Highlight”. Tick the highlights you want to explore.</p>}
      <ul>
        {highlights.map((h) => (
          <li key={h.id} className={checked.has(h.id) ? "checked" : ""}>
            <label>
              <input type="checkbox" checked={checked.has(h.id)} onChange={() => onToggle(h.id)} />
              <span>“{h.text.length > 160 ? h.text.slice(0, 160) + "…" : h.text}”</span>
            </label>
            <button className="icon" title="Remove highlight" onClick={() => onRemove(h.id)}>×</button>
          </li>
        ))}
      </ul>
    </div>
  );
}
