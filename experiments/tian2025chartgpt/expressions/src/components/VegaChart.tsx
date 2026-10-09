// tool_3 translate: specification -> chart (rendered by vega-embed)
import { useEffect, useRef, useState } from 'react';
import embed from 'vega-embed';
import type { Row, Spec } from '../../shared/types.ts';

export function VegaChart({ spec, rows, width, height }: { spec: Spec; rows: Row[]; width?: number; height?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!ref.current) return;
    let view: { finalize: () => void } | null = null;
    let cancelled = false;
    const s = {
      ...spec,
      ...(width && spec.width === undefined ? { width } : {}),
      ...(height && spec.height === undefined ? { height } : {}),
      datasets: { table: rows },
      autosize: { type: 'fit', contains: 'padding' },
    };
    setError(null);
    embed(ref.current, s as any, { actions: false, renderer: 'svg' })
      .then((r) => (cancelled ? r.finalize() : (view = r)))
      .catch((e) => setError(String(e.message ?? e)));
    return () => {
      cancelled = true;
      view?.finalize();
    };
  }, [JSON.stringify(spec), rows, width, height]);
  return (
    <div className="vega-chart">
      <div ref={ref} />
      {error && <div className="error small">Chart error: {error}</div>}
    </div>
  );
}
