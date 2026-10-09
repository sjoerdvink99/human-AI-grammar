// Process 4: r13 → translate → r14 + r15 → brush r16 → select → r17 + r18
//            → threshold r19 → select → r20 → translate → r21.
// r17 is shared with process 6, where a map region selection produces r17_2.
import { useMemo, useState, useEffect } from "react";
import type { Dataset } from "../../shared/types.ts";
import {
  computeStats,
  dailyMean,
  rowsInRange,
  selectExceedances,
  seriesByStation,
  toHistogram,
  weekly,
  type TimeRange,
} from "../lib/tools.ts";
import { BarChart, Histogram, LineChart, PALETTE, fmt } from "./charts.tsx";

export function TimeExplorer({
  ds,
  timeRange,
  onTimeRange,
  stationFilter,
  detailVersion,
  onClearRegion,
}: {
  ds: Dataset;
  timeRange: TimeRange | null; // r16
  onTimeRange: (r: TimeRange | null) => void;
  stationFilter: Set<string> | null; // set by process 6 tool match
  detailVersion: number; // 1 = r17_1, 2 = r17_2
  onClearRegion: () => void;
}) {
  // tool translate: r13 -> r14 + r15
  const overview = useMemo(() => weekly(dailyMean(ds.rows)), [ds]);
  const hist = useMemo(() => toHistogram(ds.rows), [ds]);

  // tool select: r16 -> r17 (+ station filter for r17_2) + r18
  const detailRows = useMemo(() => rowsInRange(ds.rows, timeRange, stationFilter), [ds, timeRange, stationFilter]);
  const stats = useMemo(() => computeStats(detailRows), [detailRows]);
  const stationIndex = new Map(ds.stations.map((s, i) => [s.id, i]));
  const detailSeries = useMemo(() => {
    const m = seriesByStation(detailRows);
    const long = timeRange ? timeRange[1] - timeRange[0] > 400 * 86400000 : true;
    return [...m.entries()].map(([id, pts]) => ({
      key: id,
      label: ds.stations.find((s) => s.id === id)?.name ?? id,
      points: long ? weekly(pts) : pts,
      color: PALETTE[stationIndex.get(id)! % PALETTE.length],
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detailRows]);

  // human specify r19
  const [threshold, setThreshold] = useState<number | null>(null);
  useEffect(() => setThreshold(null), [ds.id]);
  const lo = Math.min(...hist.map((b) => b.x0));
  const hi = Math.max(...hist.map((b) => b.x1));

  // tool select: r17 + r18 + r19 -> r20
  const exceed = useMemo(
    () => (threshold == null ? null : selectExceedances(detailRows, threshold, ds)),
    [detailRows, threshold, ds],
  );

  const hasDetail = timeRange != null || stationFilter != null;
  return (
    <div className="time-explorer">
      <div className="grid-2-1">
        <figure>
          <figcaption>
            Overview — weekly mean across all stations <span className="muted">(drag to select a time range)</span>
          </figcaption>
          <LineChart series={[{ key: "all", label: "mean", points: overview, color: "#334155" }]} unit={ds.unit} onBrush={onTimeRange} brush={timeRange} />
        </figure>
        <figure>
          <figcaption>Distribution of daily values</figcaption>
          <Histogram bins={hist} unit={ds.unit} threshold={threshold} />
        </figure>
      </div>

      {!hasDetail && <div className="empty">Drag across the overview chart to look at a period in detail.</div>}
      {hasDetail && (
        <>
          <figure>
            <figcaption>
              Detail — {timeRange ? "selected period" : "full period"}, per station
              <span className="version">r17 v{detailVersion}</span>
              {stationFilter && (
                <span className="badge">
                  map region: {stationFilter.size} station{stationFilter.size === 1 ? "" : "s"}{" "}
                  <button className="link" onClick={onClearRegion}>
                    clear
                  </button>
                </span>
              )}
              {timeRange && (
                <button className="link" onClick={() => onTimeRange(null)}>
                  clear period
                </button>
              )}
            </figcaption>
            <LineChart series={detailSeries} unit={ds.unit} threshold={threshold} showLegend />
          </figure>
          <div className="grid-1-1">
            {stats && (
              <div className="record">
                <div className="field-label">Statistics for this selection</div>
                <dl>
                  <dt>period</dt>
                  <dd>
                    {stats.from} → {stats.to} ({stats.days} days)
                  </dd>
                  <dt>stations</dt>
                  <dd>{stats.stations}</dd>
                  <dt>observations</dt>
                  <dd>{stats.n.toLocaleString()}</dd>
                  <dt>mean</dt>
                  <dd>
                    {fmt(stats.mean)} {ds.unit}
                  </dd>
                  <dt>min / max</dt>
                  <dd>
                    {fmt(stats.min)} / {fmt(stats.max)} {ds.unit}
                  </dd>
                  <dt>90th percentile</dt>
                  <dd>
                    {fmt(stats.p90)} {ds.unit}
                  </dd>
                </dl>
              </div>
            )}
            <div className="record">
              <div className="field-label">Threshold</div>
              <div className="row">
                <input
                  type="range"
                  min={lo}
                  max={hi}
                  step={(hi - lo) / 200}
                  value={threshold ?? stats?.p90 ?? lo}
                  onChange={(e) => setThreshold(Number(e.target.value))}
                />
                <input
                  type="number"
                  className="num"
                  value={threshold == null ? "" : Number(threshold.toFixed(2))}
                  placeholder={stats ? fmt(stats.p90) : ""}
                  onChange={(e) => setThreshold(e.target.value === "" ? null : Number(e.target.value))}
                />
                <span className="muted">{ds.unit}</span>
              </div>
              {threshold == null && <p className="muted">Set a threshold to count the days above it.</p>}
              {exceed && (
                <p>
                  <strong>{exceed.total}</strong> station-days above {fmt(exceed.threshold)} {ds.unit} ({(exceed.share * 100).toFixed(1)}% of
                  the selection).
                </p>
              )}
            </div>
          </div>
          {exceed && (
            <figure>
              <figcaption>Days above threshold, by station</figcaption>
              <BarChart bars={exceed.byStation.map((b) => ({ label: b.name, value: b.count }))} unit="days" />
            </figure>
          )}
        </>
      )}
    </div>
  );
}
