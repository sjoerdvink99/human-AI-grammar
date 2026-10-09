import { useMemo, useState } from 'react';
import { useStore } from '../store';
import type { ChartSelection, GradeValue, ResultRow } from '../types';
import { GRADES } from '../types';
import { BarChart, GRADE_COLOR, GradeStack, LineChart } from '../charts';
import { Badge, num, pct, Table } from '../ui';

/** Process 2 · [tool_6 translate]: r17 → per-category grade counts (data behind r20; also used by process 3). */
export function gradeCounts(results: ResultRow[]) {
  const cats = [...new Set(results.map((r) => r.category))].sort();
  return cats.map((category) => {
    const counts = Object.fromEntries(GRADES.map((g) => [g, 0])) as Record<GradeValue, number>;
    for (const r of results) if (r.category === category) counts[r.grade]++;
    return { category, counts };
  });
}

/** Process 2 · [tool_6 extract]: r22 + r16/r17/r18 → r23 (filtered rows). */
export function extractSelection(sel: ChartSelection, results: ResultRow[]): ResultRow[] {
  if (sel.chart === 'ratings') return results.filter((r) => r.category === sel.category && (!sel.grade || r.grade === sel.grade));
  if (sel.chart === 'metrics' && sel.grade) return results.filter((r) => (sel.grade === 'B' ? r.grade === 'A' || r.grade === 'B' : r.grade === sel.grade));
  return results;
}

export function Process2() {
  const { round } = useStore();
  const [sel, setSel] = useState<ChartSelection | null>(null); // r22
  const results = round.results ?? [];
  const counts = useMemo(() => gradeCounts(results), [results]);
  if (!round.metrics || !round.checkpoints) return <Empty />;

  const metricBars = round.metrics.filter((m) => m.metric.startsWith('Share') || m.metric.startsWith('Mean') || m.metric.includes('rate'));
  const r23 = sel ? extractSelection(sel, results) : [];
  const cp = sel?.chart === 'loss' ? round.checkpoints.find((c) => c.epoch === sel.epoch) : undefined;

  return (
    <div className="process">
      <p className="lead">
        Charts translated from the evaluation tables. Click a bar, segment or point to select it (<code>r22</code>); the extracted rows (<code>r23</code>) and detail chart (
        <code>r24</code>) appear below.
      </p>
      <div className="grid3">
        <div className="panel">
          <h3>
            Summary metrics <code>r19</code>
          </h3>
          <BarChart
            width={380}
            data={metricBars.map((m) => ({ label: m.metric, value: m.metric.startsWith('Mean') ? m.value / 3 : m.value }))}
            max={1}
            selected={sel?.chart === 'metrics' ? metricLabel(sel.grade) : undefined}
            onSelect={(label) => setSel({ chart: 'metrics', grade: label === 'Share A' ? 'A' : label === 'Share A+B' ? 'B' : undefined })}
          />
          <p className="muted small">Mean points shown as fraction of 3.</p>
        </div>
        <div className="panel">
          <h3>
            Ratings by category <code>r20</code>
          </h3>
          <GradeStack width={380} rows={counts} selected={sel?.chart === 'ratings' ? sel : undefined} onSelect={(category, grade) => setSel({ chart: 'ratings', category, grade })} />
        </div>
        <div className="panel">
          <h3>
            Checkpoints <code>r21</code>
          </h3>
          <LineChart
            width={380}
            xs={round.checkpoints.map((c) => c.epoch)}
            series={[
              { name: 'train loss', values: round.checkpoints.map((c) => c.trainLoss), color: '#3b6fb6' },
              { name: 'val loss', values: round.checkpoints.map((c) => c.valLoss), color: '#e07a2e' },
            ]}
            selectedX={sel?.chart === 'loss' ? sel.epoch : undefined}
            onSelectX={(epoch) => setSel({ chart: 'loss', epoch })}
          />
        </div>
      </div>

      {sel && (
        <div className="panel">
          <h3>
            Selection <code>r22</code>: <code>{JSON.stringify(sel)}</code>{' '}
            <button className="link" onClick={() => setSel(null)}>
              clear
            </button>
          </h3>
          {sel.chart === 'loss' && cp ? (
            <div className="row">
              <Table rows={[cp]} cols={[{ key: 'e', label: 'Epoch', render: (c) => c.epoch }, { key: 't', label: 'Train loss', render: (c) => num(c.trainLoss, 4) }, { key: 'v', label: 'Val loss', render: (c) => num(c.valLoss, 4) }]} />
              <div>
                <h4>
                  Detail <code>r24</code>
                </h4>
                <BarChart
                  data={[
                    { label: `train @ ${cp.epoch}`, value: cp.trainLoss, color: '#3b6fb6' },
                    { label: 'train @ 0', value: round.checkpoints[0].trainLoss, color: '#9db7dd' },
                    { label: `val @ ${cp.epoch}`, value: cp.valLoss ?? NaN, color: '#e07a2e' },
                    { label: 'val @ 0', value: round.checkpoints[0].valLoss ?? NaN, color: '#f0c29b' },
                  ]}
                />
              </div>
            </div>
          ) : (
            <div className="row">
              <div style={{ flex: 2 }}>
                <h4>
                  Extracted rows <code>r23</code> ({r23.length})
                </h4>
                <ResultTable rows={r23} />
              </div>
              <div>
                <h4>
                  Detail <code>r24</code>
                </h4>
                <BarChart
                  width={300}
                  data={GRADES.map((g) => ({ label: g, value: r23.filter((r) => r.grade === g).length, color: GRADE_COLOR[g] }))}
                />
                <p className="muted small">
                  Share A+B in selection: {pct(r23.filter((r) => r.points >= 2).length / (r23.length || 1))}
                </p>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const metricLabel = (g?: GradeValue) => (g === 'A' ? 'Share A' : g === 'B' ? 'Share A+B' : undefined);

export function ResultTable({ rows, onRowClick }: { rows: ResultRow[]; onRowClick?: (r: ResultRow) => void }) {
  return (
    <Table
      rows={rows}
      onRowClick={onRowClick}
      cols={[
        { key: 'g', label: 'Grade', render: (r) => <Badge color={GRADE_COLOR[r.grade]}>{r.grade}</Badge> },
        { key: 'c', label: 'Category', render: (r) => r.category },
        { key: 'i', label: 'Instruction', render: (r) => r.instruction, width: '28%' },
        { key: 'o', label: 'Student output', render: (r) => <div className="pre clamp">{r.output}</div>, width: '28%' },
        { key: 'x', label: 'Grader rationale', render: (r) => r.rationale },
      ]}
    />
  );
}

export function Empty() {
  return <p className="empty">Run process 1 for this round first (the evaluation tables r16–r18 are needed).</p>;
}
