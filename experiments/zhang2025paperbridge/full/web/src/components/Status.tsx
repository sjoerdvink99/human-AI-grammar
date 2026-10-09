export function Busy({ message }: { message: string }) {
  return (
    <div className="busy" role="status">
      <span className="spinner" /> {message}
    </div>
  );
}

export function ErrorBox({ error, onRetry }: { error: string; onRetry?: () => void }) {
  return (
    <div className="error" role="alert">
      {error} {onRetry && <button className="link" onClick={onRetry}>Retry</button>}
    </div>
  );
}
