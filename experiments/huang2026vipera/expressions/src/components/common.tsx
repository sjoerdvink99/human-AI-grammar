import { useApp } from '../store';

export const svgUri = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

export function SvgImage({ svg, alt, className }: { svg: string; alt: string; className?: string }) {
  return <img className={className} src={svgUri(svg)} alt={alt} draggable={false} />;
}

/** Loading and error state for one generative operation. */
export function OpStatus({ op, onRetry }: { op: string; onRetry?: () => void }) {
  const busy = useApp((s) => s.ui.busy[op]);
  const error = useApp((s) => s.ui.errors[op]);
  if (busy) return <div className="status"><span className="spinner" /> {busy}</div>;
  if (error) return <div className="status error">⚠ {error} {onRetry && <button className="link" onClick={onRetry}>Retry</button>}</div>;
  return null;
}

export const useBusy = (op: string) => useApp((s) => !!s.ui.busy[op]);
export const useAnyBusy = () => useApp((s) => Object.values(s.ui.busy).some(Boolean));

export function BookmarkButton({ active, onClick, title }: { active: boolean; onClick: () => void; title: string }) {
  return (
    <button className={`bookmark ${active ? 'on' : ''}`} onClick={onClick} title={title} aria-pressed={active}>
      {active ? '★' : '☆'}
    </button>
  );
}
