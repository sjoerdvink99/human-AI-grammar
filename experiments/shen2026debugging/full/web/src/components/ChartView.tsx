// [tool_2 execute]: renders one Vega-Lite spec (candidate_views, selected_view, revised_view).
import { useEffect, useRef, useState } from 'react';
import type { Result } from 'vega-embed';
import { render, type CompilerFeedback } from '../vega.ts';

export function ChartView({ spec, onRendered, className }: {
  spec: string; className?: string;
  onRendered?: (result: Result | undefined, feedback: CompilerFeedback) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<'loading' | 'ok' | 'error'>('loading');
  const [error, setError] = useState('');
  const cb = useRef(onRendered);
  cb.current = onRendered;

  useEffect(() => {
    let cancelled = false;
    let res: Result | undefined;
    setStatus('loading');
    render(ref.current!, spec).then(({ result, feedback }) => {
      if (cancelled) { result?.finalize(); return; }
      res = result;
      const err = feedback.logs.find((l) => l.level === 'error');
      setStatus(result && !err ? 'ok' : 'error');
      setError(err?.message ?? '');
      cb.current?.(result, feedback);
    });
    return () => { cancelled = true; res?.finalize(); };
  }, [spec]);

  return (
    <div className={`chart-view ${className ?? ''}`}>
      <div ref={ref} />
      {status === 'loading' && <div className="muted small">Rendering…</div>}
      {status === 'error' && <div className="chart-error">Could not render: {error || 'unknown error'}</div>}
    </div>
  );
}
