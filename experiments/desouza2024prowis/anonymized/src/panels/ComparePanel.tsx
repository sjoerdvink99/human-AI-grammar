// Process 7: r24 + r8* → extract r25 → specify r26 → execute r27 → translate r28* → select r29 → r28_2.
import { useMemo, useState } from 'react';
import { METRICS, METRIC_LABEL, type Metric } from '../../shared/types.ts';
import { useStore } from '../store.ts';
import { executeCompare, extractComparisonTable, groupBy, mean, type CompareSpec, type Statistic } from '../tools/tool1.ts';
import { BarChart, LineChart, colorFor } from '../components/charts.tsx';

export function useComparisonTable() {
  const { comparisonSets, activeSetId, results } = useStore();
  const set = comparisonSets.find((c) => c.id === activeSetId) ?? null;
  const table = useMemo(() => (set ? extractComparisonTable(set, results) : []), [set, results]); // r25
  return { set, table };
}

export function SetPicker() {
  const { comparisonSets, activeSetId, set } = useStore();
  return (
    <label>
      Set{' '}
      <select value={activeSetId ?? ''} onChange={(e) => set({ activeSetId: e.target.value })}>
        {comparisonSets.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
    </label>
  );
}

export function ComparePanel() {
  const { tree } = useStore();
  const { set, table } = useComparisonTable();
  const [spec, setSpec] = useState<CompareSpec>({ metric: 'area', statistic: 'mean', groupBy: 'scenario' }); // r26
  const [range, setRange] = useState<[number, number] | null>(null); // r29
  const result = useMemo(() => executeCompare(table, spec), [table, spec]); // r27

  if (!set) return <p className="hint">Check nodes in the run tree and press “Create from … checked” to build a comparison set.</p>;
  if (table.length === 0) return <p className="hint">No finished runs in “{set.name}” yet.</p>;

  const groups = [...groupBy(result, (r) => r.group)];
  const label = (g: string) => (spec.groupBy === 'scenario' ? tree.scenarios[g]?.spec.name ?? g : `${tree.scenarios[table.find((r) => r.runId === g)?.scenarioId ?? '']?.spec.name ?? ''} · m${table.find((r) => r.runId === g)?.member}`);
  // r28* — translate r27 (and r29) into charts
  const series = groups.map(([g, rows], i) => ({ id: g, label: label(g), values: rows.map((r) => r.value), color: colorFor(i), width: 1.8 }));
  const [a, b] = range ?? [0, Infinity];
  const bars = groups.map(([g, rows], i) => ({ label: label(g), value: mean(rows.filter((r) => r.t >= a && r.t <= b).map((r) => r.value)), color: colorFor(i) }));

  return (
    <div className="analysis">
      <div className="row controls">
        <SetPicker />
        <label>
          Metric{' '}
          <select value={spec.metric} onChange={(e) => setSpec({ ...spec, metric: e.target.value as Metric })}>
            {METRICS.map((m) => (
              <option key={m} value={m}>
                {METRIC_LABEL[m]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Statistic{' '}
          <select value={spec.statistic} onChange={(e) => setSpec({ ...spec, statistic: e.target.value as Statistic })}>
            {(['mean', 'median', 'min', 'max', 'p90'] as Statistic[]).map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label>
          Group by{' '}
          <select value={spec.groupBy} onChange={(e) => setSpec({ ...spec, groupBy: e.target.value as CompareSpec['groupBy'] })}>
            <option value="scenario">scenario</option>
            <option value="run">run</option>
          </select>
        </label>
        <span className="muted">{table.length} rows</span>
      </div>
      <div className="chart-grid">
        <LineChart
          title={`${spec.statistic} of ${METRIC_LABEL[spec.metric]} — drag to select a time range`}
          xLabel="time step"
          yLabel={spec.metric}
          series={series}
          brush={range}
          onBrush={setRange}
          legend
        />
        <BarChart title={range ? `Average over steps ${range[0]}–${range[1]}` : 'Average over all steps'} items={bars} />
      </div>
    </div>
  );
}
