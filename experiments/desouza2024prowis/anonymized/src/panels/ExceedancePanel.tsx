// Process 8: r25 → specify r30 → execute r31 → translate r32* → select r33 → r32_2.
import { useMemo, useState } from 'react';
import { METRICS, METRIC_LABEL, type Metric } from '../../shared/types.ts';
import { useStore } from '../store.ts';
import { executeExceedance, groupBy, type ExceedSpec } from '../tools/tool1.ts';
import { DotPlot, LineChart, colorFor, fmt } from '../components/charts.tsx';
import { SetPicker, useComparisonTable } from './ComparePanel.tsx';

const DEFAULT_THRESHOLD: Record<Metric, number> = { area: 0.15, volume: 150, maxDepth: 1 };

export function ExceedancePanel() {
  const { tree } = useStore();
  const { set, table } = useComparisonTable();
  const [spec, setSpec] = useState<ExceedSpec>({ metric: 'area', threshold: DEFAULT_THRESHOLD.area }); // r30
  const [range, setRange] = useState<[number, number] | null>(null); // r33
  const result = useMemo(() => executeExceedance(table, spec), [table, spec]); // r31

  if (!set) return <p className="hint">Create a comparison set first (check nodes in the run tree).</p>;
  if (table.length === 0) return <p className="hint">No finished runs in “{set.name}” yet.</p>;

  const scenarios = [...groupBy(result.probability, (r) => r.scenarioId)];
  const name = (sid: string) => tree.scenarios[sid]?.spec.name ?? sid;
  const inRange = (v: number) => !range || (v >= range[0] && v <= range[1]);
  // r32* — exceedance line chart (with the brushed subset as dashed lines) and peak dot plot
  const series = scenarios.flatMap(([sid, rows], i) => {
    const base = { id: sid, label: name(sid), values: rows.map((r) => r.p), color: colorFor(i), width: 2 };
    if (!range) return [base];
    const sel = table.filter((r) => r.scenarioId === sid && result.peaks.some((p) => p.runId === r.runId && inRange(p.peak)));
    const byT = [...groupBy(sel, (r) => r.t)].sort((a, b) => a[0] - b[0]);
    const n = new Set(sel.map((r) => r.runId)).size;
    return [
      { ...base, opacity: 0.35 },
      { id: sid + '-sel', label: `${name(sid)} (brushed: ${n} runs)`, values: byT.map(([, rs]) => rs.filter((r) => r[spec.metric] > spec.threshold).length / Math.max(1, n)), color: colorFor(i), dashed: true, width: 2 },
    ];
  });
  const selected = result.peaks.filter((p) => inRange(p.peak));

  return (
    <div className="analysis">
      <div className="row controls">
        <SetPicker />
        <label>
          Metric{' '}
          <select
            value={spec.metric}
            onChange={(e) => {
              const m = e.target.value as Metric;
              setSpec({ metric: m, threshold: DEFAULT_THRESHOLD[m] });
              setRange(null);
            }}
          >
            {METRICS.map((m) => (
              <option key={m} value={m}>
                {METRIC_LABEL[m]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Threshold <input type="number" step="any" value={spec.threshold} onChange={(e) => Number.isFinite(+e.target.value) && setSpec({ ...spec, threshold: +e.target.value })} />
        </label>
      </div>
      <div className="chart-grid">
        <LineChart title={`P(${spec.metric} > ${fmt(spec.threshold)}) across members`} xLabel="time step" yLabel="probability" series={series} legend />
        <DotPlot
          title="Peak value per run — drag vertically to select a range"
          yLabel={`peak ${spec.metric}`}
          threshold={spec.threshold}
          brush={range}
          onBrush={setRange}
          groups={scenarios.map(([sid], i) => ({
            label: name(sid),
            color: colorFor(i),
            points: result.peaks.filter((p) => p.scenarioId === sid).map((p) => ({ id: `${name(sid)} m${p.member}`, value: p.peak })),
          }))}
        />
      </div>
      {range && (
        <p className="muted small-text">
          {selected.length} runs with peak in {fmt(range[0])}–{fmt(range[1])}: {selected.map((p) => `${name(p.scenarioId)} m${p.member}`).join(', ')}
        </p>
      )}
    </div>
  );
}
