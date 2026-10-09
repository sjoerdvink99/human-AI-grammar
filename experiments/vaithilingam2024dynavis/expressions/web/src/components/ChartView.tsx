// tool_4 translate: chart_spec + (transformed) data -> chart (visual)
import { useEffect, useRef, useState } from "react";
import embed, { type Result } from "vega-embed";
import type { ChartSpec, Row } from "../../../shared/types";
import { DATA_SOURCE } from "../../../shared/tools";

export function renderableSpec(spec: ChartSpec, rows: Row[]): ChartSpec {
  return { ...spec, data: { name: DATA_SOURCE }, datasets: { [DATA_SOURCE]: rows } };
}

export function ChartView({ spec, rows }: { spec: ChartSpec | null; rows: Row[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!ref.current || !spec) return;
    let result: Result | null = null;
    let cancelled = false;
    setError(null);
    embed(ref.current, renderableSpec(spec, rows) as any, { actions: { export: true, source: false, compiled: false, editor: false, fullscreen: false } as any, renderer: "svg" })
      .then((r) => {
        if (cancelled) r.finalize();
        else result = r;
      })
      .catch((e) => !cancelled && setError((e as Error).message));
    return () => {
      cancelled = true;
      result?.finalize();
    };
  }, [spec, rows]);

  if (!spec) return <div className="chart-empty">No chart yet. Load data and describe the chart you want.</div>;
  return (
    <div className="chart-wrap">
      {error && <div className="error">Render error: {error}</div>}
      <div ref={ref} className="chart" />
    </div>
  );
}
