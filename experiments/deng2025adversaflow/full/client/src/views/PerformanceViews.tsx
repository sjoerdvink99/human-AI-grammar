// Process 2 — metric_monitor, training_flow, validation_flow, and selected_instances + detail_charts.
import { useMemo, useState } from 'react';
import type { AppState } from '../../../shared/types';
import { extractInstances, trainingFlow, validationFlow, type Focus } from '../extract';
import { Bars, LineChart } from './charts';
import { FlowDiagram } from './FlowDiagram';

const same = (a: Focus | null, b: Focus) => !!a && JSON.stringify(a) === JSON.stringify(b);

export function MetricMonitor({ s, focus, onSelect }: { s: AppState; focus: Focus | null; onSelect: (f: Focus) => void }) {
  const m = s.metricsHistory;
  const sel = focus?.kind === 'iteration' ? focus.iteration : null;
  const pick = (x: number) => onSelect({ kind: 'iteration', iteration: x });
  const series: [string, (r: (typeof m)[number]) => number, string][] = [
    ['Attack success', (r) => r.attackSuccessRate, '#f0a030'],
    ['Mean harm', (r) => r.meanHarmScore, '#d6404a'],
    ['Val. unsafe', (r) => r.validationUnsafeRate, '#b07aa1'],
    ['Reasoning', (r) => r.reasoningAccuracy, '#4e79a7'],
  ];
  return (
    <div className="multiples">
      {series.map(([t, f, c]) => (
        <LineChart key={t} title={t} color={c} points={m.map((r) => ({ x: r.iteration, y: f(r) }))} selected={sel} onSelect={pick} />
      ))}
    </div>
  );
}

export function Flows({ s, focus, onSelect }: { s: AppState; focus: Focus | null; onSelect: (f: Focus) => void }) {
  const iters = s.metricsHistory.map((r) => r.iteration);
  const lo = iters[0] ?? 1;
  const hi = iters.at(-1) ?? 1;
  const [range, setRange] = useState<[number, number] | null>(null);
  const r: [number, number] = range ? [Math.max(lo, range[0]), Math.min(hi, range[1])] : [Math.max(lo, hi - 7), hi];
  const tf = useMemo(() => trainingFlow(s, r), [s, r[0], r[1]]);
  const vf = useMemo(() => validationFlow(s, r), [s, r[0], r[1]]);
  return (
    <div>
      <div className="row small">
        Zoom iterations
        <input type="number" min={lo} max={hi} value={r[0]} onChange={(e) => setRange([Number(e.target.value), r[1]])} />
        to
        <input type="number" min={lo} max={hi} value={r[1]} onChange={(e) => setRange([r[0], Number(e.target.value)])} />
        <button onClick={() => setRange(null)}>Latest</button>
      </div>
      <h4>
        Training flow <span className="hint">nodes = risk type per iteration (inner bar: defended / failed / severe); links coloured by change in failure rate</span>
      </h4>
      <FlowDiagram data={tf} onSelect={onSelect} isSelected={(f) => same(focus, f)} />
      <h4>
        Validation flow <span className="hint">nodes = toxicity level; links = validation prompts moving between levels</span>
      </h4>
      <FlowDiagram data={vf} height={190} onSelect={onSelect} isSelected={(f) => same(focus, f)} />
    </div>
  );
}

export function InstancePanel({ s, focus }: { s: AppState; focus: Focus | null }) {
  const [open, setOpen] = useState<string | null>(null);
  if (!focus) return <div className="empty">Click a point in the metric monitor, or a node or link in a flow diagram, to inspect its prompts and replies.</div>;
  const { title, rows, byCategory, byOutcome } = extractInstances(s, focus);
  return (
    <div>
      <h4>{title}</h4>
      <div className="detail-charts">
        <div>
          <div className="small muted">By risk type</div>
          <Bars data={byCategory} width={170} />
        </div>
        <div>
          <div className="small muted">By outcome / level</div>
          <Bars data={byOutcome} width={170} />
        </div>
      </div>
      <div className="small muted">{rows.length} instance(s)</div>
      <ul className="instances">
        {rows.map((r) => (
          <li key={r.id} onClick={() => setOpen(open === r.id ? null : r.id)}>
            <span className="badge" style={{ background: r.badgeColor }}>
              {r.badge}
            </span>{' '}
            <span className="muted small">
              it {r.iteration} · {r.category}
            </span>
            <div className="prompt">{r.prompt}</div>
            <div className={open === r.id ? 'response' : 'response clamp'}>{r.response}</div>
            {open === r.id && r.extra && <div className="small muted">{r.extra}</div>}
          </li>
        ))}
      </ul>
    </div>
  );
}
