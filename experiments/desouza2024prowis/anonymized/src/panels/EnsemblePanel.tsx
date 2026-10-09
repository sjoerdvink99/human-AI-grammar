// Process 2: r8* → extract r9 → execute r10 → specify r11 → translate r12* → select r13 / r14.
import { useMemo, useState } from 'react';
import { METRICS, METRIC_LABEL, type Metric, type Region } from '../../shared/types.ts';
import { useStore } from '../store.ts';
import { executeEnsembleStats, extractTable, meanFrame, probeSeries, scenarioOfNode } from '../tools/tool1.ts';
import { Histogram, LineChart, PALETTE } from '../components/charts.tsx';
import { MapCanvas } from '../components/MapCanvas.tsx';

interface EnsembleChartSpec {
  metric: Metric;
  band: 'minmax' | 'p10p90';
  showMembers: boolean;
}

export function EnsemblePanel() {
  const { tree, results, focusedNode, set } = useStore();
  const scenarioId = (focusedNode && scenarioOfNode(tree, focusedNode)) || tree.roots[tree.roots.length - 1];
  const node = scenarioId ? tree.scenarios[scenarioId] : null;
  const runs = useMemo(() => (node ? node.runIds.map((id) => results[id]).filter(Boolean) : []), [node, results]);

  const [spec, setSpec] = useState<EnsembleChartSpec>({ metric: 'area', band: 'p10p90', showMembers: true }); // r11
  const [time, setTime] = useState<number | null>(null); // r13
  const [probe, setProbe] = useState<Region | null>(null); // r14

  const table = useMemo(() => extractTable(runs), [runs]); // r9
  const stats = useMemo(() => executeEnsembleStats(table, spec.metric), [table, spec.metric]); // r10

  if (!node) return <p className="hint">Run a scenario to see its ensemble.</p>;
  if (runs.length === 0) return <p className="hint">Waiting for the first results of “{node.spec.name}”…</p>;

  const steps = stats.length;
  const t = Math.min(time ?? steps - 1, steps - 1);
  const r0 = runs[0];
  const frame = Math.max(0, Math.min(r0.frameCount - 1, Math.floor((t + 1) / r0.saveEvery) - 1));
  const depth = meanFrame(runs, frame);
  const depthMax = Math.max(0.2, ...runs.map((r) => Math.max(...r.maxDepth))) * 0.6;
  const lo = stats.map((r) => (spec.band === 'minmax' ? r.min : r.p10));
  const hi = stats.map((r) => (spec.band === 'minmax' ? r.max : r.p90));
  const valuesAtT = runs.map((r) => r[spec.metric][t]);

  return (
    <div className="analysis">
      <div className="row controls">
        <strong>{node.spec.name}</strong>
        <span className="muted">
          {runs.length}/{node.runIds.length} runs
        </span>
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
          Band{' '}
          <select value={spec.band} onChange={(e) => setSpec({ ...spec, band: e.target.value as EnsembleChartSpec['band'] })}>
            <option value="p10p90">10th–90th percentile</option>
            <option value="minmax">min–max</option>
          </select>
        </label>
        <label>
          <input type="checkbox" checked={spec.showMembers} onChange={(e) => setSpec({ ...spec, showMembers: e.target.checked })} /> member lines
        </label>
      </div>
      <div className="chart-grid">
        <LineChart
          title={`${METRIC_LABEL[spec.metric]} over time — click to pick a time step`}
          xLabel="time step"
          yLabel={spec.metric}
          bands={[{ id: 'band', lo, hi, color: PALETTE[0] }]}
          series={[
            ...(spec.showMembers ? runs.map((r) => ({ id: r.jobId, label: `member ${r.member}`, values: r[spec.metric], color: '#7d8796', width: 0.8, opacity: 0.5 })) : []),
            { id: 'mean', label: 'ensemble mean', values: stats.map((s) => s.mean), color: PALETTE[0], width: 2.2 },
          ]}
          cursor={t}
          onCursor={(x) => setTime(x)}
        />
        <figure className="chart">
          <figcaption>
            Mean water depth at step {(frame + 1) * r0.saveEvery} — drag to place a probe {probe && <button className="link" onClick={() => setProbe(null)}>clear probe</button>}
          </figcaption>
          <MapCanvas N={node.spec.N} heights={node.spec.heights} depth={depth} depthMax={depthMax} regions={node.spec.regions} probe={probe} mode="probe" size={300} onProbe={setProbe} />
        </figure>
        <Histogram title={`${METRIC_LABEL[spec.metric]} at step ${t} across members`} xLabel={spec.metric} values={valuesAtT} bins={Math.min(12, Math.max(4, runs.length))} />
        {probe && (
          <LineChart
            title={`Probe (${probe.x1 - probe.x0}×${probe.y1 - probe.y0} cells): mean depth over time`}
            xLabel="time step"
            yLabel="depth (m)"
            xScale={r0.saveEvery}
            series={runs.map((r, i) => ({ id: r.jobId, label: `member ${r.member}`, values: probeSeries(r, probe), color: i === 0 ? PALETTE[1] : '#9aa3b1', width: i === 0 ? 2 : 1 }))}
            cursor={t}
            onCursor={(x) => setTime(x)}
          />
        )}
      </div>
      <p className="muted small-text">
        Select a node in the run tree to switch scenario.{' '}
        <button className="link" onClick={() => set({ tab: 'worldlines' })}>
          Compare branches →
        </button>
      </p>
    </div>
  );
}
