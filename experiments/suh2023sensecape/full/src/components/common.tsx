import { useStore } from '../store';
import { useCanvasId } from '../canvasContext';

export function Spinner({ label }: { label?: string }) {
  return (
    <span className="spinner-wrap">
      <span className="spinner" />
      {label && <span>{label}</span>}
    </span>
  );
}

export function ErrorBox({ error, onRetry }: { error?: string; onRetry: () => void }) {
  return (
    <div className="error-box nodrag">
      <span>⚠ {error ?? 'Generation failed'}</span>
      <button onClick={onRetry}>Retry</button>
    </div>
  );
}

/** Badge shown on a node that has become a portal to a lower-level canvas (process 15). */
export function PortalBadge({ portalTo }: { portalTo?: string }) {
  const target = useStore((s) => (portalTo ? s.canvases[portalTo] : undefined));
  const setActive = useStore((s) => s.setActive);
  useCanvasId();
  if (!target) return null;
  return (
    <button className="portal-badge nodrag" onClick={() => setActive(target.id)} title="Open the child canvas">
      ↘ {target.topic}
    </button>
  );
}
