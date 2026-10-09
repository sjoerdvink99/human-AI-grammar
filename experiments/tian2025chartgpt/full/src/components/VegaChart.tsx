// tool_3 translate: Vega-Lite specification → rendered chart.
import { useEffect, useRef, useState } from 'react';
import embed from 'vega-embed';
import type { Cell, VegaLiteSpec } from '../../shared/types.ts';

export function VegaChart({ spec, rows, width, height }: { spec: VegaLiteSpec; rows: Record<string, Cell>[]; width?: number; height?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!ref.current) return;
    let view: { finalize: () => void } | undefined;
    let cancelled = false;
    setError(null);
    const full = { ...spec, datasets: { table: rows }, ...(width ? { width } : {}), ...(height ? { height } : {}), autosize: { type: 'fit', contains: 'padding' } };
    embed(ref.current, full as any, { actions: false, renderer: 'svg' })
      .then((r) => {
        if (cancelled) r.finalize();
        else view = r;
      })
      .catch((e) => !cancelled && setError(String(e?.message ?? e)));
    return () => {
      cancelled = true;
      view?.finalize();
    };
  }, [spec, rows, width, height]);
  return (
    <div className="vega-chart">
      <div ref={ref} />
      {error && <div className="error">Render error: {error}</div>}
    </div>
  );
}
