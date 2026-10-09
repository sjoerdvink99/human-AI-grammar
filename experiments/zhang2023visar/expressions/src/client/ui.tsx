import type { ReactNode } from "react";

export function Status({ loading, error, label, onRetry }: { loading: boolean; error: string | null; label?: string; onRetry?: () => void }) {
  if (loading)
    return (
      <div className="status loading">
        <span className="spinner" /> {label ?? "Thinking…"}
      </div>
    );
  if (error)
    return (
      <div className="status error">
        {error} {onRetry && <button className="link" onClick={onRetry}>Try again</button>}
      </div>
    );
  return null;
}

export function CheckList({
  items,
  selected,
  onToggle,
  render,
}: {
  items: string[];
  selected: string[];
  onToggle: (item: string) => void;
  render?: (item: string) => ReactNode;
}) {
  return (
    <ul className="checklist">
      {items.map((it) => (
        <li key={it} className={selected.includes(it) ? "on" : ""}>
          <label>
            <input type="checkbox" checked={selected.includes(it)} onChange={() => onToggle(it)} />
            <span>{render ? render(it) : it}</span>
          </label>
        </li>
      ))}
    </ul>
  );
}

export const toggle = (list: string[], item: string) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);

export function Focus({ text, label = "Selected passage" }: { text: string; label?: string }) {
  return (
    <div className="focus">
      <div className="focus-label">{label}</div>
      <blockquote>{text}</blockquote>
    </div>
  );
}
