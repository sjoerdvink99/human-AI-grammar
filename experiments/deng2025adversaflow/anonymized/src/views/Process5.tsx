import { useMemo, useState } from 'react';
import { useStore } from '../store';
import type { Correction, ResultRow } from '../types';
import { errorAnalysis } from '../tools/evaluate';
import { correctionToRecord } from '../tools/data';
import { trainAdapter } from '../tools/train';
import { BarChart, GRADE_COLOR } from '../charts';
import { Badge, num, pct, Table } from '../ui';
import { Empty } from './Process2';

/**
 * Process 5: r17 + r13 → [tool_3 evaluate] r31 → [tool_6 translate] r32 → [human select] r33
 *   → [tool_6 extract] r34 r35 r36 → [human modify] r37 → [tool_2 train] r13_2
 */
export function Process5() {
  const { state, round, updateRound } = useStore();
  const [category, setCategory] = useState<string | null>(null); // r33
  const [editing, setEditing] = useState<ResultRow | null>(null);
  const [draft, setDraft] = useState(''); // r37 being written
  const [msg, setMsg] = useState('');
  const r31 = useMemo(() => (round.results && round.adapter ? errorAnalysis(round.results, round.adapter) : []), [round.results, round.adapter]);
  if (!round.results || !round.adapter) return <Empty />;

  // [tool_6 extract] r33 + r17 → r34 (examples), r35 (their points), r36 (chart)
  const r34 = category ? round.results.filter((r) => r.category === category).sort((a, b) => a.points - b.points) : [];
  const r35 = r34.map((r) => r.points);
  const version = (round.adapterHistory?.length ?? 0) + 1;

  function retrain() {
    if (!editing || !round.adapter) return;
    const r37: Correction = { taskId: editing.taskId, instruction: editing.instruction, category: editing.category, response: draft.trim() };
    const records = [...round.adapter.records.filter((r) => r.id !== `${r37.taskId}_fix`), correctionToRecord(r37)];
    // [tool_2 train] r37 + r13_n → r13_{n+1}: continue training from current weights with the correction added.
    const { adapter } = trainAdapter(records, [], { epochs: Math.max(5, Math.round((round.config?.epochs ?? state.config.epochs) / 2)), learningRate: round.config?.learningRate ?? state.config.learningRate }, round.adapter);
    updateRound({
      adapter,
      adapterHistory: [...(round.adapterHistory ?? []), round.adapter],
      corrections: [...(round.corrections ?? []).filter((c) => c.taskId !== r37.taskId), r37],
    });
    setMsg(`Retrained: r13_${version + 1} has ${adapter.records.length} records (was ${round.adapter.records.length}). Re-run process 1 step 8 to regenerate test outputs with it.`);
    setEditing(null);
  }

  return (
    <div className="process">
      <p className="lead">Find the categories where the trained student fails, inspect the failing examples, correct one, and continue training with it.</p>
      <div className="row">
        <div className="panel">
          <h3>
            Error analysis <code>r31</code>
          </h3>
          <Table
            rows={r31}
            onRowClick={(r) => setCategory(r.category)}
            rowClass={(r) => (r.category === category ? 'selected' : '')}
            cols={[
              { key: 'c', label: 'Category', render: (r) => r.category },
              { key: 'n', label: 'Test n', render: (r) => r.n },
              { key: 'f', label: 'Failures (C/D)', render: (r) => r.failures },
              { key: 'r', label: 'Failure rate', render: (r) => pct(r.failureRate) },
              { key: 'm', label: 'Mean points', render: (r) => num(r.meanPoints, 2) },
              { key: 't', label: 'Train records in r13', render: (r) => r.trainRecords },
            ]}
          />
        </div>
        <div className="panel">
          <h3>
            Failure rate by category <code>r32</code> <span className="muted small">(click to select r33)</span>
          </h3>
          <BarChart
            data={r31.map((r) => ({ label: r.category, value: r.failureRate, color: '#d1495b' }))}
            max={1}
            selected={category ?? undefined}
            onSelect={setCategory}
          />
        </div>
      </div>

      {category && (
        <div className="panel">
          <h3>
            Category <code>r33</code> = <Badge>{category}</Badge>
          </h3>
          <div className="row">
            <div style={{ flex: 2 }}>
              <h4>
                Examples <code>r34</code> — click one to correct it
              </h4>
              <Table
                rows={r34}
                onRowClick={(r) => {
                  setEditing(r);
                  setDraft(r.output);
                  setMsg('');
                }}
                rowClass={(r) => (editing?.taskId === r.taskId ? 'selected' : '')}
                cols={[
                  { key: 'g', label: 'Grade', render: (r) => <Badge color={GRADE_COLOR[r.grade]}>{r.grade}</Badge> },
                  { key: 'p', label: 'Points r35', render: (r) => r.points },
                  { key: 'i', label: 'Instruction', render: (r) => r.instruction, width: '35%' },
                  { key: 'o', label: 'Output', render: (r) => <div className="pre clamp">{r.output}</div> },
                ]}
              />
            </div>
            <div>
              <h4>
                Points per example <code>r36</code>
              </h4>
              <BarChart width={300} max={3} data={r34.map((r, i) => ({ label: `#${i + 1} ${r.instruction.slice(0, 14)}…`, value: r35[i], color: GRADE_COLOR[r.grade] }))} />
            </div>
          </div>
        </div>
      )}

      {editing && (
        <div className="panel">
          <h3>
            [human modify] corrected response <code>r37</code>
          </h3>
          <p>
            <b>Instruction:</b> {editing.instruction}
          </p>
          <p className="muted small">
            <b>Reference (r7):</b> {editing.reference}
          </p>
          <p className="muted small">
            <b>Grader:</b> {editing.rationale}
          </p>
          <textarea rows={6} value={draft} onChange={(e) => setDraft(e.target.value)} />
          <div className="run-bar">
            <button className="link" onClick={() => setDraft(editing.reference)}>
              start from reference
            </button>
            <button className="primary" disabled={!draft.trim()} onClick={retrain}>
              Train with correction → r13_{version + 1}
            </button>
            <button className="link" onClick={() => setEditing(null)}>
              cancel
            </button>
          </div>
        </div>
      )}
      {msg && <div className="notice">{msg}</div>}
      {round.adapterHistory?.length ? (
        <div className="panel small">
          Adapter versions:{' '}
          {[...round.adapterHistory, round.adapter].map((a, i) => (
            <span key={i}>
              <code>r13_{i + 1}</code> ({a.records.length} records){' '}
            </span>
          ))}
          <button
            className="link"
            onClick={() => updateRound({ adapter: round.adapterHistory!.at(-1), adapterHistory: round.adapterHistory!.slice(0, -1), corrections: round.corrections?.slice(0, -1) })}
          >
            revert last
          </button>
        </div>
      ) : null}
    </div>
  );
}
