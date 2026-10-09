export function Progress({ running, log, error, label }: { running: boolean; log: string[]; error: string | null; label?: string }) {
  if (!running && !error) return null;
  return (
    <div className={`progress ${error ? 'progress-error' : ''}`} role="status" aria-live="polite">
      {running && (
        <div className="progress-line">
          <span className="spinner" aria-hidden /> {log[log.length - 1] ?? label ?? 'Working…'}
        </div>
      )}
      {error && <div>⚠ {error}</div>}
    </div>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="empty">{children}</div>;
}
