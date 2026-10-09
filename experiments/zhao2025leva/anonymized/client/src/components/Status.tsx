export function Loading({ text }: { text: string }) {
  return <div className="loading"><span className="spinner" /> {text}</div>;
}

export function ErrorBox({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return (
    <div className="error">
      {text} {onRetry && <button className="link" onClick={onRetry}>Retry</button>}
    </div>
  );
}
