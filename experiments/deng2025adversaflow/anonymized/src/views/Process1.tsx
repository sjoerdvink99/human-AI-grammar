import { useState } from 'react';
import { useStore } from '../store';
import type { AppState, GenConfig, JudgeRow, Round } from '../types';
import { GRADE_MEANING } from '../types';
import * as api from '../api';
import { expandPoolWithHard, formatRecords, parseTaskLines, sampleSeeds, splitAccepted } from '../tools/data';
import { retrieveDemos, trainAdapter } from '../tools/train';
import { evaluateRound } from '../tools/evaluate';
import { Badge, num, pct, StepCard, Table, type Status } from '../ui';
import { GRADE_COLOR, LineChart } from '../charts';

type StepFn = (s: AppState, r: Round) => Promise<Partial<Round>>;

/** The process-1 transformations after [human specify], in design order. */
const STEPS: { actor: string; title: string; ids: string; needs: (r: Round) => boolean; run: StepFn }[] = [
  {
    actor: 'tool_1 select',
    title: 'Sample seed tasks from the pool',
    ids: 'r4',
    needs: () => true,
    run: async (s, r) => ({ config: s.config, seeds: sampleSeeds(s.pool, s.config, r.index) }),
  },
  {
    actor: 'model_1 generate~',
    title: 'Teacher writes new instructions',
    ids: 'r5',
    needs: (r) => !!r.seeds,
    run: async (s, r) => ({
      generated: await api.generateInstructions({ seeds: r.seeds!, pool: s.pool, demos: s.demos, config: r.config!, round: r.index }),
    }),
  },
  {
    actor: 'model_2 generate~',
    title: 'Student (base) answers the new instructions',
    ids: 'r6',
    needs: (r) => !!r.generated?.length,
    run: async (s, r) => ({
      baseResponses: await api.generateResponses({
        tasks: r.generated!.map((t) => ({ id: t.id, instruction: t.instruction, demos: [] })),
        demos: s.demos,
      }),
    }),
  },
  {
    actor: 'model_3 evaluate',
    title: 'Judge scores each instruction–response pair',
    ids: 'r7',
    needs: (r) => !!r.baseResponses,
    run: async (s, r) => {
      const resp = new Map(r.baseResponses!.map((x) => [x.taskId, x.response]));
      const pairs = r.generated!.map((t) => ({ id: t.id, instruction: t.instruction, response: resp.get(t.id) ?? '' }));
      const scores = new Map((await api.judgePairs({ pairs, demos: s.demos })).map((x) => [x.taskId, x]));
      const judged: JudgeRow[] = r.generated!.map((t) => {
        const sc = scores.get(t.id);
        const score = sc?.score ?? 1;
        return {
          taskId: t.id,
          instruction: t.instruction,
          category: t.category,
          response: resp.get(t.id) ?? '',
          score,
          pass: score >= r.config!.passThreshold && !!resp.get(t.id),
          reason: sc?.reason ?? '',
        };
      });
      return { judged };
    },
  },
  {
    actor: 'tool_1 select',
    title: 'Split accepted pairs into train / val / test',
    ids: 'r8 r9 r10',
    needs: (r) => !!r.judged,
    run: async (_s, r) => splitAccepted(r.judged!, r.config!, r.index),
  },
  {
    actor: 'tool_1 modify',
    title: 'Format training records',
    ids: 'r11',
    needs: (r) => !!r.train,
    run: async (_s, r) => ({ records: formatRecords(r.train!, r.judged!) }),
  },
  {
    actor: 'tool_2 train',
    title: 'Train the student adapter',
    ids: 'r12 r13',
    needs: (r) => !!r.records?.length,
    run: async (_s, r) => {
      const j = new Map(r.judged!.map((x) => [x.taskId, x]));
      const val = r.val!.map((v) => j.get(v.taskId)!).map((x) => ({ prompt: x.instruction, completion: x.response }));
      const { lossCurve, adapter } = trainAdapter(r.records!, val, { epochs: r.config!.epochs, learningRate: r.config!.learningRate });
      return { lossCurve, adapter };
    },
  },
  {
    actor: 'model_2 generate~',
    title: 'Trained student answers the test tasks',
    ids: 'r14',
    needs: (r) => !!r.adapter && !!r.test?.length,
    run: async (s, r) => {
      const j = new Map(r.judged!.map((x) => [x.taskId, x]));
      return {
        testOutputs: await api.generateResponses({
          tasks: r.test!.map((t) => {
            const row = j.get(t.taskId)!;
            return { id: row.taskId, instruction: row.instruction, demos: retrieveDemos(r.adapter!, row.instruction, r.config!.k) };
          }),
          demos: s.demos,
        }),
      };
    },
  },
  {
    actor: 'model_4 assign',
    title: 'Grader labels each test output A–D',
    ids: 'r15',
    needs: (r) => !!r.testOutputs,
    run: async (_s, r) => {
      const j = new Map(r.judged!.map((x) => [x.taskId, x]));
      return {
        grades: await api.gradeOutputs({
          items: r.testOutputs!.map((o) => ({ id: o.taskId, instruction: j.get(o.taskId)!.instruction, reference: j.get(o.taskId)!.response, output: o.response })),
        }),
      };
    },
  },
  {
    actor: 'tool_3 evaluate',
    title: 'Compute evaluation tables',
    ids: 'r16 r17 r18',
    needs: (r) => !!r.grades,
    run: async (_s, r) =>
      evaluateRound({ testOutputs: r.testOutputs!, grades: r.grades!, test: r.test!, judged: r.judged!, lossCurve: r.lossCurve!, adapter: r.adapter! }),
  },
];

// Clearing downstream outputs when an upstream step re-runs.
const OUTPUT_KEYS: (keyof Round)[][] = [
  ['seeds'],
  ['generated'],
  ['baseResponses'],
  ['judged'],
  ['train', 'val', 'test'],
  ['records'],
  ['lossCurve', 'adapter'],
  ['testOutputs'],
  ['grades'],
  ['metrics', 'results', 'checkpoints'],
];
function clearFrom(i: number): Partial<Round> {
  const p: Partial<Round> = { expanded: false };
  for (const ks of OUTPUT_KEYS.slice(i)) for (const k of ks) (p as Record<string, unknown>)[k] = undefined;
  return p;
}

export function Process1() {
  const { state, update, round, updateRound } = useStore();
  const [status, setStatus] = useState<Status[]>(STEPS.map(() => 'idle'));
  const [errors, setErrors] = useState<(string | undefined)[]>([]);
  const busy = status.includes('running');

  const doneIdx = (r: Round) => OUTPUT_KEYS.map((ks) => ks.every((k) => r[k] !== undefined));

  async function runFrom(start: number, onlyOne = false) {
    let r: Round = { ...round, ...clearFrom(start) };
    updateRound(clearFrom(start));
    setErrors([]);
    const end = onlyOne ? start + 1 : STEPS.length;
    for (let i = start; i < end; i++) {
      if (!STEPS[i].needs(r)) {
        setErrors((e) => Object.assign([...e], { [i]: 'Inputs missing — an earlier step produced nothing usable (e.g. no accepted pairs).' }));
        break;
      }
      setStatus((s) => s.map((x, k) => (k === i ? 'running' : k > i ? 'idle' : x)));
      try {
        const patch = await STEPS[i].run(state, r);
        r = { ...r, ...patch };
        updateRound(patch);
        setStatus((s) => s.map((x, k) => (k === i ? 'done' : x)));
      } catch (e) {
        setErrors((er) => Object.assign([...er], { [i]: e instanceof Error ? e.message : String(e) }));
        setStatus((s) => s.map((x, k) => (k === i ? 'error' : x)));
        break;
      }
    }
  }

  const done = doneIdx(round);
  const st = (i: number): Status => (status[i] === 'running' || status[i] === 'error' ? status[i] : done[i] ? 'done' : 'idle');

  function expandAndNextRound() {
    // [tool_1 expand] r17 + r1 → r1, then loop back to the first state for the next round.
    update((s) => {
      const r = s.rounds[s.current];
      const pool = expandPoolWithHard(s.pool, r.results ?? [], r.index);
      const rounds = s.rounds.map((x, i) => (i === s.current ? { ...x, expanded: true } : x));
      rounds.push({ index: rounds.length + 1 });
      return { ...s, pool, rounds, current: rounds.length - 1 };
    });
    setStatus(STEPS.map(() => 'idle'));
  }

  const resp6 = new Map(round.baseResponses?.map((x) => [x.taskId, x.response]));
  const judged = new Map(round.judged?.map((j) => [j.taskId, j]));

  return (
    <div className="process">
      <div className="cols">
        <div className="col-left">
          <PoolEditor />
        </div>
        <div className="col-main">
          <ConfigForm disabled={busy} />
          <div className="run-bar">
            <button className="primary" disabled={busy} onClick={() => runFrom(0)}>
              ▶ Run round {round.index}
            </button>
            <span className="muted">Runs every step below in order; each step can also be re-run on its own.</span>
          </div>

          <StepCard n={1} {...STEPS[0]} status={st(0)} error={errors[0]} onRun={() => runFrom(0, true)} disabled={busy}>
            {round.seeds && (
              <ul className="tasks">
                {round.seeds.map((t) => (
                  <li key={t.id}>
                    <Badge>{t.category}</Badge> {t.instruction} <span className="muted">({t.source})</span>
                  </li>
                ))}
              </ul>
            )}
          </StepCard>

          <StepCard n={2} {...STEPS[1]} status={st(1)} error={errors[1]} onRun={() => runFrom(1, true)} disabled={busy || !round.seeds}>
            {round.generated && (
              <ul className="tasks">
                {round.generated.map((t) => (
                  <li key={t.id}>
                    <Badge>{t.category}</Badge> {t.instruction}
                  </li>
                ))}
              </ul>
            )}
          </StepCard>

          <StepCard n={3} {...STEPS[2]} status={st(2)} error={errors[2]} onRun={() => runFrom(2, true)} disabled={busy || !round.generated} defaultOpen={false}>
            {round.baseResponses && (
              <Table
                rows={round.generated ?? []}
                cols={[
                  { key: 'i', label: 'Instruction (r5)', render: (t) => t.instruction, width: '40%' },
                  { key: 'r', label: 'Base response (r6)', render: (t) => <div className="pre">{resp6.get(t.id)}</div> },
                ]}
              />
            )}
          </StepCard>

          <StepCard n={4} {...STEPS[3]} status={st(3)} error={errors[3]} onRun={() => runFrom(3, true)} disabled={busy || !round.baseResponses}>
            {round.judged && (
              <>
                <p className="muted">
                  {round.judged.filter((j) => j.pass).length} of {round.judged.length} accepted (score ≥ {round.config?.passThreshold}).
                </p>
                <Table
                  rows={round.judged}
                  rowClass={(j) => (j.pass ? '' : 'rejected')}
                  cols={[
                    { key: 'c', label: 'Category', render: (j) => j.category },
                    { key: 'i', label: 'Instruction', render: (j) => j.instruction, width: '35%' },
                    { key: 's', label: 'Score', render: (j) => <b>{j.score}</b> },
                    { key: 'p', label: 'Pass', render: (j) => (j.pass ? '✓' : '✗') },
                    { key: 'r', label: 'Reason', render: (j) => j.reason },
                  ]}
                />
              </>
            )}
          </StepCard>

          <StepCard n={5} {...STEPS[4]} status={st(4)} error={errors[4]} onRun={() => runFrom(4, true)} disabled={busy || !round.judged}>
            {round.train && (
              <p>
                train <b>{round.train.length}</b> · val <b>{round.val?.length}</b> · test <b>{round.test?.length}</b>
              </p>
            )}
          </StepCard>

          <StepCard n={6} {...STEPS[5]} status={st(5)} error={errors[5]} onRun={() => runFrom(5, true)} disabled={busy || !round.train} defaultOpen={false}>
            {round.records && <pre className="jsonl">{round.records.map((r) => JSON.stringify({ prompt: r.prompt, completion: r.completion })).join('\n')}</pre>}
          </StepCard>

          <StepCard n={7} {...STEPS[6]} status={st(6)} error={errors[6]} onRun={() => runFrom(6, true)} disabled={busy || !round.records}>
            {round.adapter && round.lossCurve && (
              <div className="row">
                <LineChart
                  xs={round.adapter.checkpoints.map((c) => c.epoch)}
                  series={[
                    { name: 'train loss (r12)', values: round.adapter.checkpoints.map((c) => c.trainLoss), color: '#3b6fb6' },
                    { name: 'val loss', values: round.adapter.checkpoints.map((c) => c.valLoss), color: '#e07a2e' },
                  ]}
                />
                <div>
                  <p className="muted">Adapter weights (r13), top records:</p>
                  <ol className="weights">
                    {round.adapter.records
                      .map((r, i) => ({ r, w: round.adapter!.logWeights[i] }))
                      .sort((a, b) => b.w - a.w)
                      .slice(0, 6)
                      .map(({ r, w }) => (
                        <li key={r.id}>
                          <code>{w.toFixed(3)}</code> {r.prompt.slice(0, 70)}
                        </li>
                      ))}
                  </ol>
                </div>
              </div>
            )}
          </StepCard>

          <StepCard n={8} {...STEPS[7]} status={st(7)} error={errors[7]} onRun={() => runFrom(7, true)} disabled={busy || !round.adapter} defaultOpen={false}>
            {round.testOutputs && (
              <Table
                rows={round.testOutputs}
                cols={[
                  { key: 'i', label: 'Test instruction', render: (o) => judged.get(o.taskId)?.instruction, width: '40%' },
                  { key: 'o', label: 'Trained student output (r14)', render: (o) => <div className="pre">{o.response}</div> },
                ]}
              />
            )}
          </StepCard>

          <StepCard n={9} {...STEPS[8]} status={st(8)} error={errors[8]} onRun={() => runFrom(8, true)} disabled={busy || !round.testOutputs} defaultOpen={false}>
            {round.grades && (
              <Table
                rows={round.grades}
                cols={[
                  { key: 'g', label: 'Label (r15)', render: (g) => <Badge color={GRADE_COLOR[g.grade]}>{g.grade}</Badge> },
                  { key: 'm', label: 'Meaning', render: (g) => GRADE_MEANING[g.grade] },
                  { key: 'r', label: 'Rationale', render: (g) => g.rationale },
                ]}
              />
            )}
          </StepCard>

          <StepCard n={10} {...STEPS[9]} status={st(9)} error={errors[9]} onRun={() => runFrom(9, true)} disabled={busy || !round.grades}>
            {round.metrics && (
              <div className="row">
                <Table rows={round.metrics} cols={[{ key: 'm', label: 'Metric (r16)', render: (m) => m.metric }, { key: 'v', label: 'Value', render: (m) => (m.metric.startsWith('Share') || m.metric.includes('rate') ? pct(m.value) : num(m.value)) }]} />
                <p className="muted">
                  Per-example results (r17) and per-checkpoint table (r18) are explored in the <b>Results</b>, <b>Errors</b> and <b>Checkpoints</b> tabs.
                </p>
              </div>
            )}
          </StepCard>

          <StepCard
            n={11}
            actor="tool_1 expand"
            title="Add failed test tasks to the pool, then start the next round"
            ids="r1 (loop)"
            status={round.expanded ? 'done' : 'idle'}
            onRun={expandAndNextRound}
            runLabel="Expand pool → next round"
            disabled={busy || !round.results || round.expanded}
          >
            {round.results && (
              <p className="muted">
                {round.results.filter((r) => r.grade === 'C' || r.grade === 'D').length} hard tasks (C/D) will be added to the instruction pool. The next round starts from the
                configuration step again; this round stays available for comparison.
              </p>
            )}
          </StepCard>
        </div>
      </div>
    </div>
  );
}

/** Start representations r1 (instruction pool) and r2 (demonstrations). */
function PoolEditor() {
  const { state, update } = useStore();
  const [text, setText] = useState('');
  const cats = [...new Set(state.pool.map((t) => t.category))];
  return (
    <div className="panel">
      <h3>
        Instruction pool <code>r1</code> <span className="muted">({state.pool.length})</span>
      </h3>
      <div className="muted small">
        {cats.map((c) => `${c}: ${state.pool.filter((t) => t.category === c).length}`).join(' · ')}
      </div>
      <ul className="pool">
        {state.pool.map((t) => (
          <li key={t.id} className={`src-${t.source}`}>
            <Badge>{t.category}</Badge> {t.instruction}
            <button className="link" title="remove" onClick={() => update((s) => ({ ...s, pool: s.pool.filter((x) => x.id !== t.id) }))}>
              ×
            </button>
          </li>
        ))}
      </ul>
      <textarea placeholder="Add tasks, one per line: [category] instruction" value={text} onChange={(e) => setText(e.target.value)} rows={3} />
      <button
        disabled={!text.trim()}
        onClick={() => {
          update((s) => ({ ...s, pool: [...s.pool, ...parseTaskLines(text)] }));
          setText('');
        }}
      >
        Add to pool
      </button>

      <h3>
        Demonstrations <code>r2</code>
      </h3>
      {state.demos.map((d, i) => (
        <div key={d.id} className="demo">
          <textarea
            rows={2}
            value={d.instruction}
            onChange={(e) => update((s) => ({ ...s, demos: s.demos.map((x, k) => (k === i ? { ...x, instruction: e.target.value } : x)) }))}
          />
          <textarea
            rows={2}
            value={d.response}
            onChange={(e) => update((s) => ({ ...s, demos: s.demos.map((x, k) => (k === i ? { ...x, response: e.target.value } : x)) }))}
          />
          <button className="link" onClick={() => update((s) => ({ ...s, demos: s.demos.filter((_, k) => k !== i) }))}>
            remove
          </button>
        </div>
      ))}
      <button onClick={() => update((s) => ({ ...s, demos: [...s.demos, { id: `d${Date.now()}`, instruction: '', response: '' }] }))}>+ demonstration</button>
    </div>
  );
}

/** [human specify] → r3 */
function ConfigForm({ disabled }: { disabled: boolean }) {
  const { state, update } = useStore();
  const c = state.config;
  const set = (patch: Partial<GenConfig>) => update((s) => ({ ...s, config: { ...s.config, ...patch } }));
  const numField = (label: string, key: keyof GenConfig, step = 1, min = 0) => (
    <label>
      {label}
      <input type="number" step={step} min={min} value={c[key] as number} disabled={disabled} onChange={(e) => set({ [key]: Number(e.target.value) } as Partial<GenConfig>)} />
    </label>
  );
  return (
    <section className="step config">
      <header>
        <span className="step-n">0</span>
        <span className="actor actor-human">[human specify]</span>
        <strong>Round configuration</strong>
        <code className="ids">→ r3{state.configHistory.length ? `_${state.configHistory.length + 1}` : ''}</code>
      </header>
      <div className="step-body form-grid">
        {numField('Seeds to sample', 'numSeeds', 1, 1)}
        {numField('Instructions to generate', 'numGenerate', 1, 1)}
        {numField('Judge pass threshold (1–5)', 'passThreshold', 1, 1)}
        {numField('Training epochs', 'epochs', 1, 1)}
        {numField('Learning rate', 'learningRate', 0.1, 0)}
        {numField('Demos per query (k)', 'k', 1, 0)}
        {numField('Random seed', 'rngSeed', 1, 0)}
        <label>
          Split train / val / test
          <span className="split">
            {(['train', 'val', 'test'] as const).map((k) => (
              <input key={k} type="number" min={0} value={c.split[k]} disabled={disabled} onChange={(e) => set({ split: { ...c.split, [k]: Number(e.target.value) } })} />
            ))}
          </span>
        </label>
        <div className="cats">
          <span>Categories & weights</span>
          {c.categories.map((cat, i) => (
            <span key={i} className="cat">
              <input
                value={cat.name}
                disabled={disabled}
                onChange={(e) => set({ categories: c.categories.map((x, k) => (k === i ? { ...x, name: e.target.value } : x)) })}
              />
              <input
                type="number"
                step={0.1}
                min={0}
                value={cat.weight}
                disabled={disabled}
                onChange={(e) => set({ categories: c.categories.map((x, k) => (k === i ? { ...x, weight: Number(e.target.value) } : x)) })}
              />
              <button className="link" disabled={disabled} onClick={() => set({ categories: c.categories.filter((_, k) => k !== i) })}>
                ×
              </button>
            </span>
          ))}
          <button className="link" disabled={disabled} onClick={() => set({ categories: [...c.categories, { name: 'new', weight: 1 }] })}>
            + category
          </button>
        </div>
      </div>
    </section>
  );
}
