// tool_4 translate: spec record + table -> rendered chart (r6 / r31)
import { useEffect, useRef, useState } from 'react';
import embed, { type Result } from 'vega-embed';
import type { ChartSpec, Dataset } from '../../../shared/types';

export function ChartView({ spec, data }: { spec: ChartSpec | null; data: Dataset | null }) {
  const ref = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!ref.current || !spec || !data) return;
    let result: Result | null = null;
    let cancelled = false;
    const full = {
      width: 'container',
      height: 320,
      ...spec,
      data: { values: data.rows.map((r) => ({ ...r })) },
    };
    setError(null);
    embed(ref.current, full as never, { actions: { export: true, source: false, compiled: false, editor: false } })
      .then((r) => {
        if (cancelled) r.finalize();
        else result = r;
      })
      .catch((e: Error) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
      result?.finalize();
    };
  }, [spec, data]);

  if (!spec) return <div className="placeholder">No chart yet. Describe a chart to create one.</div>;
  return (
    <div className="chart-view">
      {error && <div className="error">Render failed: {error}</div>}
      <div ref={ref} className="chart-canvas" />
    </div>
  );
}
