export const pct = (v: number | null | undefined) => (v === null || v === undefined ? "—" : `${Math.round(v * 100)}%`);

/** A numeric evaluation shown as a bar instead of a raw number. */
export function Bar({ label, value, text }: { label: string; value: number | null; text?: string }) {
  return (
    <div className="bar" title={`${label}: ${pct(value)}${text ? ` (${text})` : ""}`}>
      <span className="bar-label">{label}</span>
      <span className="bar-track">
        <span className="bar-fill" style={{ width: value === null ? 0 : `${Math.max(2, value * 100)}%` }} />
      </span>
      <span className="bar-val">{pct(value)}</span>
      {text && <span className="bar-text">{text}</span>}
    </div>
  );
}

export function Delta({ v, unit = "" }: { v: number | null; unit?: string }) {
  if (v === null) return <span className="delta">—</span>;
  const s = unit === "%" ? `${v > 0 ? "+" : ""}${Math.round(v * 100)}%` : `${v > 0 ? "+" : ""}${v}`;
  return <span className={`delta ${v > 0 ? "up" : v < 0 ? "down" : ""}`}>{s}</span>;
}
