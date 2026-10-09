// tool_5 — renderer. `[tool_5 translate]`: records and specs → visuals (r4, r14*, r22*, r24, r27, r31*).
import { useEffect, useRef, useState } from 'react';
import embed from 'vega-embed';
import type { Composition, DataSchema, FieldProfile, Row } from '../types';
import { chartToVl } from './tool4_vegalite';

const CONFIG = {
  font: 'Inter, system-ui, sans-serif',
  axis: { labelFontSize: 10, titleFontSize: 10, labelLimit: 80 },
  legend: { labelFontSize: 10, titleFontSize: 10 },
  view: { stroke: '#e2e5ea' },
  range: { category: ['#3b6fd8', '#e0812c', '#3aa17e', '#c4475b', '#8a62c9', '#7c8796', '#d1a520', '#3fb3c4'] },
  mark: { color: '#3b6fd8' },
};

/** Render a Vega-Lite spec that reads data named `table`. */
export function VegaChart({ spec, rows, width = 200, height = 140 }: { spec: Record<string, unknown>; rows: Row[]; width?: number; height?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!ref.current) return;
    let view: { finalize(): void } | null = null;
    let cancelled = false;
    const isConcat = 'hconcat' in spec || 'vconcat' in spec;
    const hasFacet = (spec.encoding as Record<string, unknown> | undefined)?.row || (spec.encoding as Record<string, unknown> | undefined)?.column;
    const full = {
      ...spec,
      ...(isConcat ? {} : { width: hasFacet ? Math.round(width / 2.5) : width, height: hasFacet ? Math.round(height / 2) : height }),
      datasets: { table: rows },
      config: CONFIG,
    };
    embed(ref.current, full as never, { actions: false, renderer: 'svg' })
      .then((r) => {
        if (cancelled) r.finalize();
        else view = r;
        setErr(null);
      })
      .catch((e) => setErr(String(e?.message ?? e)));
    return () => {
      cancelled = true;
      view?.finalize();
    };
  }, [spec, rows, width, height]);
  return (
    <div className="vega-wrap">
      <div ref={ref} />
      {err && <div className="error small">render error: {err}</div>}
    </div>
  );
}

/** r4 — one summary chart per profiled field. */
export function fieldSummarySpec(f: FieldProfile): Record<string, unknown> {
  const base = { data: { name: 'table' } };
  if (f.type === 'quantitative')
    return { ...base, mark: 'bar', encoding: { x: { field: f.name, bin: { maxbins: 20 }, type: 'quantitative', title: null }, y: { aggregate: 'count', title: null } } };
  if (f.type === 'temporal')
    return { ...base, mark: 'area', encoding: { x: { field: f.name, timeUnit: 'yearmonth', type: 'temporal', title: null }, y: { aggregate: 'count', title: null } } };
  return {
    ...base,
    mark: 'bar',
    transform: [{ aggregate: [{ op: 'count', as: 'n' }], groupby: [f.name] }, { window: [{ op: 'rank', as: 'rk' }], sort: [{ field: 'n', order: 'descending' }] }, { filter: 'datum.rk <= 10' }],
    encoding: { y: { field: f.name, type: f.type, sort: '-x', title: null }, x: { field: 'n', type: 'quantitative', title: null } },
  };
}

/** r27 / r31 — a composition rendered as one concatenated Vega-Lite view. */
export function compositionSpec(c: Composition, _schema?: DataSchema): Record<string, unknown> {
  const views = c.views.map((v) => {
    const s = chartToVl(v.mark, v.encodings) as Record<string, unknown>;
    delete s.$schema;
    delete s.data;
    const facet = v.encodings.some((e) => e.channel === 'row' || e.channel === 'column');
    return { ...s, width: facet ? 90 : 170, height: facet ? 80 : 150, title: v.role === 'main' ? 'main view' : 'related view' };
  });
  return { data: { name: 'table' }, [c.layout]: views, resolve: { scale: { color: 'independent' } } };
}
