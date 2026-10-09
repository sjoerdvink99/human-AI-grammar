/**
 * Process 3: sessions_1* -> [human select] brush histograms -> session_filters_1
 * -> [tool select] (server) -> matching_sessions_1* -> [human select] -> session_1
 */
import * as d3 from "d3";
import { useEffect, useRef, useState } from "react";
import { META_FIELD_LABELS, NUMERIC_META_FIELDS, type NumericMetaField, type SessionFilters, type SessionMeta } from "../../../shared/types.ts";

export function SessionBrowser({ selected, onSelect }: { selected: string | null; onSelect: (id: string) => void }) {
  const [filters, setFilters] = useState<SessionFilters>({});
  const [all, setAll] = useState<SessionMeta[]>([]);
  const [matching, setMatching] = useState<SessionMeta[]>([]);

  useEffect(() => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(filters)) if (v) q.set(k, `${v[0]},${v[1]}`);
    fetch(`/api/sessions?${q}`)
      .then((r) => r.json())
      .then((d: { all: SessionMeta[]; matching: SessionMeta[] }) => {
        setAll(d.all);
        setMatching(d.matching);
      });
  }, [filters]);

  const setRange = (f: NumericMetaField, r: [number, number] | null) =>
    setFilters((prev) => {
      const next = { ...prev };
      if (r) next[f] = r;
      else delete next[f];
      return next;
    });

  return (
    <div className="session-browser">
      <div className="histograms">
        {NUMERIC_META_FIELDS.map((f) => (
          <Histogram key={f} field={f} all={all} matching={matching} range={filters[f] ?? null} onBrush={(r) => setRange(f, r)} />
        ))}
        <div className="filter-summary">
          {matching.length} of {all.length} sessions match
          {Object.keys(filters).length > 0 && (
            <button className="link" onClick={() => setFilters({})}>
              clear filters
            </button>
          )}
        </div>
      </div>
      <div className="session-table-wrap">
        <table className="session-table">
          <thead>
            <tr>
              <th>Session</th>
              <th>Recorded</th>
              <th>Dur.</th>
              <th>Frames</th>
              <th>Cycles</th>
              <th>Obj. conf</th>
              <th>Act. conf</th>
              <th>Errors</th>
              <th>Steps</th>
              <th>Models</th>
            </tr>
          </thead>
          <tbody>
            {matching.map((s) => (
              <tr key={s.id} className={s.id === selected ? "sel" : ""} onClick={() => onSelect(s.id)}>
                <td>{s.name}</td>
                <td>{new Date(s.createdAt).toLocaleString()}</td>
                <td>{s.durationSec}s</td>
                <td>{s.frameCount}</td>
                <td>{s.inferenceCount}</td>
                <td>{s.meanObjectConfidence.toFixed(2)}</td>
                <td>{s.meanActionConfidence.toFixed(2)}</td>
                <td>{s.errorCount}</td>
                <td>{s.stepsReached}</td>
                <td className="muted">{s.provider}</td>
              </tr>
            ))}
            {!matching.length && (
              <tr>
                <td colSpan={10} className="muted">
                  {all.length ? "No session passes the filters." : "No recorded sessions yet — record one in Live mode, or run `npm run seed`."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Histogram({
  field,
  all,
  matching,
  range,
  onBrush,
}: {
  field: NumericMetaField;
  all: SessionMeta[];
  matching: SessionMeta[];
  range: [number, number] | null;
  onBrush: (r: [number, number] | null) => void;
}) {
  const W = 170;
  const H = 70;
  const M = { l: 6, r: 6, t: 4, b: 16 };
  const brushRef = useRef<SVGGElement>(null);
  const values = all.map((s) => s[field]);
  const [lo, hi] = d3.extent(values) as [number, number];
  const domain: [number, number] = lo === undefined ? [0, 1] : lo === hi ? [lo - 0.5, hi + 0.5] : [lo, hi];
  const x = d3.scaleLinear().domain(domain).nice(8).range([M.l, W - M.r]);
  const bin = d3.bin().domain(x.domain() as [number, number]).thresholds(x.ticks(8));
  const binsAll = bin(values);
  const binsMatch = bin(matching.map((s) => s[field]));
  const y = d3
    .scaleLinear()
    .domain([0, d3.max(binsAll, (b) => b.length) || 1])
    .range([H - M.b, M.t]);

  const onBrushRef = useRef(onBrush);
  onBrushRef.current = onBrush;
  const xRef = useRef(x);
  xRef.current = x;

  useEffect(() => {
    if (!brushRef.current) return;
    const brush = d3
      .brushX()
      .extent([
        [M.l, M.t],
        [W - M.r, H - M.b],
      ])
      .on("end", (ev: d3.D3BrushEvent<unknown>) => {
        if (!ev.sourceEvent) return;
        const sel = ev.selection as [number, number] | null;
        onBrushRef.current(sel ? [xRef.current.invert(sel[0]), xRef.current.invert(sel[1])] : null);
      });
    const g = d3.select(brushRef.current);
    g.call(brush);
    if (range) g.call(brush.move, [xRef.current(range[0]), xRef.current(range[1])]);
    else g.call(brush.move, null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range?.[0], range?.[1], all.length]);

  return (
    <div className="histogram">
      <div className="hlabel">{META_FIELD_LABELS[field]}</div>
      <svg width={W} height={H}>
        {binsAll.map((b, i) => (
          <rect key={`a${i}`} x={x(b.x0!) + 1} width={Math.max(0, x(b.x1!) - x(b.x0!) - 2)} y={y(b.length)} height={y(0) - y(b.length)} fill="#d5dbe3" />
        ))}
        {binsMatch.map((b, i) => (
          <rect key={`m${i}`} x={x(b.x0!) + 1} width={Math.max(0, x(b.x1!) - x(b.x0!) - 2)} y={y(b.length)} height={y(0) - y(b.length)} fill="#4e79a7" />
        ))}
        <line x1={M.l} x2={W - M.r} y1={H - M.b} y2={H - M.b} stroke="#889" />
        {x.ticks(4).map((t) => (
          <text key={t} x={x(t)} y={H - 3} fontSize={9} textAnchor="middle" fill="#667">
            {t}
          </text>
        ))}
        <g ref={brushRef} />
      </svg>
    </div>
  );
}
