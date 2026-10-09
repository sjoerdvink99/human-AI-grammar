export function Status({ busy, error }: { busy: string | null; error: string | null }) {
  if (busy)
    return (
      <span className="status busy">
        <span className="spinner" /> {busy}
      </span>
    );
  if (error) return <span className="status error">⚠ {error}</span>;
  return null;
}
