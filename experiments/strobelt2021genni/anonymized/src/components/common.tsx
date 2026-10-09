import type { Rule } from "../types";

const PALETTE = ["#2f6fdb", "#d9590b", "#1a8f5a", "#9b3fc4", "#c22f5d", "#0f8a9c", "#8a6d0b", "#5a5a5a"];

export function labelColor(label: string, labels: string[]): string {
  const i = labels.indexOf(label);
  return PALETTE[(i < 0 ? 7 : i) % PALETTE.length];
}

export function LabelBadge({ label, labels, title }: { label: string; labels: string[]; title?: string }) {
  const c = labelColor(label, labels);
  return (
    <span className="badge" style={{ borderColor: c, color: c }} title={title}>
      {label}
    </span>
  );
}

/** Categorical choice from the fixed label set; `suggested` marks a model proposal. */
export function LabelChoice({
  labels,
  value,
  suggested,
  onChange,
  disabled,
}: {
  labels: string[];
  value: string | null;
  suggested?: string | null;
  onChange: (l: string) => void;
  disabled?: boolean;
}) {
  return (
    <div className="chips" role="radiogroup">
      {labels.map((l) => {
        const c = labelColor(l, labels);
        const on = value === l;
        return (
          <button
            key={l}
            role="radio"
            aria-checked={on}
            disabled={disabled}
            className={`chip ${on ? "on" : ""}`}
            style={on ? { background: c, borderColor: c } : { borderColor: c, color: c }}
            onClick={() => onChange(l)}
          >
            {l}
            {suggested === l && <span className="sugg" title="model suggestion">✦</span>}
          </button>
        );
      })}
    </div>
  );
}

export function Spinner({ text }: { text?: string }) {
  return (
    <span className="spinner">
      <span className="dot" />
      {text ?? "Working…"}
    </span>
  );
}

export function ErrorNote({ error }: { error: string | null }) {
  return error ? <div className="error">⚠ {error}</div> : null;
}

/** Read-only rule tree, optionally selectable (used for r9 / r10 in P3). */
export function RuleTree({
  rules,
  labels,
  selectedId,
  onSelect,
}: {
  rules: Rule[];
  labels: string[];
  selectedId?: string | null;
  onSelect?: (r: Rule) => void;
}) {
  if (!rules.length) return <div className="muted">No rules.</div>;
  return (
    <ul className="tree">
      {rules.map((r) => (
        <li key={r.id}>
          <div
            className={`node ${onSelect ? "clickable" : ""} ${selectedId === r.id ? "selected" : ""}`}
            onClick={() => onSelect?.(r)}
          >
            <span className="rid">{r.id}</span> {r.criterion} <span className="arrow">→</span>{" "}
            <LabelBadge label={r.label} labels={labels} />
          </div>
          {r.children.length > 0 && <RuleTree rules={r.children} labels={labels} selectedId={selectedId} onSelect={onSelect} />}
        </li>
      ))}
    </ul>
  );
}
