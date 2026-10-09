interface ChipProps {
  label: string;
  selected: boolean;
  onToggle: () => void;
  onExpand?: () => void;
  expanded?: boolean;
  expanding?: boolean;
  variant?: "keyword" | "tone" | "concept";
}

/** A selectable suggestion (human select on a language* collection). */
export function Chip({ label, selected, onToggle, onExpand, expanded, expanding, variant = "keyword" }: ChipProps) {
  return (
    <span className={`chip chip-${variant} ${selected ? "selected" : ""}`}>
      <button className="chip-label" onClick={onToggle} aria-pressed={selected} title={selected ? "Deselect" : "Select"}>
        {selected ? "✓ " : ""}
        {label}
      </button>
      {onExpand && (
        <button
          className={`chip-expand ${expanded ? "on" : ""}`}
          onClick={onExpand}
          disabled={expanding}
          title="Expand into visual concepts"
        >
          {expanding ? "…" : expanded ? "▾" : "⤢"}
        </button>
      )}
    </span>
  );
}
