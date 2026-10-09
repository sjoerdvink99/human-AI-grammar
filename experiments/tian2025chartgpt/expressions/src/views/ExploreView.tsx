// Processes 1–4: table -> utterance -> beam search over steps -> charts; select a chart; edit steps; configure.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChartConfig, Path, Spec, StepAnswers, Table, TableContext } from '../../shared/types.ts';
import { STEP_LABELS, STEP_NAMES } from '../../shared/types.ts';
import { describeStep } from '../../shared/steps.ts';
import { configToSpec, specToConfig } from '../../shared/spec.ts';
import { getJson, streamEvents, uploadCsv } from '../api.ts';
import { VegaChart } from '../components/VegaChart.tsx';
import { TablePanel } from './TablePanel.tsx';
import { StepsPanel } from './StepsPanel.tsx';
import { ConfigPanel } from './ConfigPanel.tsx';

/** One round of process 1 (a loop iteration with a possibly modified utterance). */
interface Round {
  id: number;
  tableName: string;
  utterance: string;
  candidatePaths: Path[][]; // candidate_paths_1..6
  retainedPaths: Path[];
  specifications: Spec[];
  status: 'running' | 'done' | 'error';
  error?: string;
  startedAt: number;
}

/** A version of the selected chart: chart_1/step_answers_1, chart_2/step_answers_3, chart_3/configuration_2 … */
export interface ChartVersion {
  label: string;
  source: 'selected' | 'regenerated' | 'configured';
  stepAnswers: StepAnswers | null;
  specification: Spec;
  configuration?: ChartConfig;
}

export function ExploreView() {
  const [tables, setTables] = useState<string[]>([]);
  const [table, setTable] = useState<Table | null>(null);
  const [tableContext, setTableContext] = useState<TableContext | null>(null);
  const [tableError, setTableError] = useState<string | null>(null);
  const [utterance, setUtterance] = useState('');
  const [rounds, setRounds] = useState<Round[]>([]);
  const [activeRound, setActiveRound] = useState<number | null>(null);
  const [chartSelection, setChartSelection] = useState<{ roundId: number; index: number } | null>(null);
  const [versions, setVersions] = useState<ChartVersion[]>([]);
  const [currentVersion, setCurrentVersion] = useState(0);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    getJson<string[]>('/api/tables').then((t) => {
      setTables(t);
      if (t.includes('cars')) loadTable('cars');
    });
  }, []);

  // tool_2 extract: table -> table_context (computed on the server when the table is loaded)
  async function loadTable(name: string) {
    setTableError(null);
    try {
      const r = await getJson<{ table: Table; tableContext: TableContext }>(`/api/tables/${encodeURIComponent(name)}`);
      setTable(r.table);
      setTableContext(r.tableContext);
    } catch (e) {
      setTableError((e as Error).message);
    }
  }
  async function onUpload(file: File) {
    setTableError(null);
    try {
      const r = await uploadCsv(file.name, await file.text());
      setTables((t) => [...new Set([...t, r.table.name])].sort());
      setTable(r.table);
      setTableContext(r.tableContext);
    } catch (e) {
      setTableError((e as Error).message);
    }
  }

  const round = rounds.find((r) => r.id === activeRound) ?? null;
  const running = rounds.some((r) => r.status === 'running');

  // human_2 specify utterance -> model_1 select/expand ... -> tool_2 select -> tool_2 compose
  async function run() {
    if (!table || !utterance.trim() || running) return;
    const id = Date.now();
    const r: Round = { id, tableName: table.name, utterance: utterance.trim(), candidatePaths: [], retainedPaths: [], specifications: [], status: 'running', startedAt: id };
    setRounds((rs) => [...rs, r]);
    setActiveRound(id);
    setChartSelection(null);
    const update = (f: (r: Round) => Round) => setRounds((rs) => rs.map((x) => (x.id === id ? f(x) : x)));
    const ac = new AbortController();
    abortRef.current = ac;
    try {
      await streamEvents(
        '/api/generate',
        { tableName: table.name, utterance: r.utterance },
        (e) => {
          if (e.type === 'step') update((x) => ({ ...x, candidatePaths: [...x.candidatePaths.slice(0, e.stepIndex), e.candidatePaths] }));
          if (e.type === 'retained') update((x) => ({ ...x, retainedPaths: e.retainedPaths, specifications: e.specifications, status: 'done' }));
          if (e.type === 'error') update((x) => ({ ...x, status: 'error', error: e.message }));
        },
        ac.signal,
      );
      update((x) => (x.status === 'running' ? { ...x, status: x.retainedPaths.length ? 'done' : 'error', error: x.error ?? 'no charts produced' } : x));
    } catch (e) {
      update((x) => ({ ...x, status: 'error', error: (e as Error).name === 'AbortError' ? 'cancelled' : (e as Error).message }));
    }
  }

  // human_2 select chart -> tool_2 extract chart_1 + step_answers_1 + specification_1
  function selectChart(rnd: Round, index: number) {
    setChartSelection({ roundId: rnd.id, index });
    setVersions([{ label: `Chart ${index + 1} (as generated)`, source: 'selected', stepAnswers: rnd.retainedPaths[index].steps, specification: rnd.specifications[index] }]);
    setCurrentVersion(0);
  }

  const selectedRound = rounds.find((r) => r.id === chartSelection?.roundId) ?? null;
  const version = versions[currentVersion] ?? null;
  const rows = useMemo(() => table?.rows ?? [], [table]);

  function addVersion(v: ChartVersion, replaceIfConfigured = false) {
    const base = versions.slice(0, currentVersion + 1);
    if (replaceIfConfigured && base.length > 1 && base[base.length - 1].source === 'configured') {
      base[base.length - 1] = v;
      setVersions(base);
      setCurrentVersion(base.length - 1);
    } else {
      setVersions([...base, v]);
      setCurrentVersion(base.length);
    }
  }
  // the configuration form is keyed on the last non-configured version so typing does not remount it
  let baseIdx = currentVersion;
  while (baseIdx > 0 && versions[baseIdx]?.source === 'configured') baseIdx--;
  const [viewNonce, setViewNonce] = useState(0);

  const tableMismatch = selectedRound && table && selectedRound.tableName !== table.name;

  return (
    <main className="explore">
      <aside className="sidebar">
        <TablePanel tables={tables} table={table} tableContext={tableContext} error={tableError} onPick={loadTable} onUpload={onUpload} />
      </aside>

      <section className="center">
        <div className="querybar card">
          <label className="label" htmlFor="utterance">
            What do you want to see? {rounds.length > 0 && <span className="muted">— edit the request and run again; earlier rounds stay below</span>}
          </label>
          <div className="row">
            <textarea
              id="utterance"
              rows={2}
              value={utterance}
              placeholder={table ? `e.g. "which ${table.columns[1] ?? 'group'} has the highest average ${table.columns.find((c) => tableContext?.columns.find((x) => x.name === c)?.type === 'quantitative') ?? 'value'}?"` : 'Load a table first'}
              onChange={(e) => setUtterance(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) run();
              }}
            />
            <div className="col">
              <button className="primary" disabled={!table || !utterance.trim() || running} onClick={run}>
                {running ? 'Generating…' : rounds.length ? 'Run again' : 'Generate charts'}
              </button>
              {running && (
                <button className="ghost" onClick={() => abortRef.current?.abort()}>
                  Cancel
                </button>
              )}
            </div>
          </div>
        </div>

        {rounds.length > 0 && (
          <div className="rounds">
            {rounds.map((r, i) => (
              <button
                key={r.id}
                className={r.id === activeRound ? 'chip active' : 'chip'}
                title={r.utterance}
                onClick={() => {
                  setActiveRound(r.id);
                  setUtterance(r.utterance);
                }}
              >
                #{i + 1} {r.utterance.length > 40 ? r.utterance.slice(0, 38) + '…' : r.utterance}
                {r.status === 'running' && ' ⏳'}
                {r.status === 'error' && ' ⚠'}
              </button>
            ))}
          </div>
        )}

        {round && <BeamProgress round={round} />}

        {round?.status === 'error' && <div className="error card">Generation failed: {round.error}</div>}

        {round && round.retainedPaths.length > 0 && (
          <div className="gallery">
            {round.retainedPaths.map((p, i) => {
              const selected = chartSelection?.roundId === round.id && chartSelection.index === i;
              const tbl = round.tableName === table?.name ? rows : null;
              return (
                <div
                  key={i}
                  className={selected ? 'card chart-card selected' : 'card chart-card'}
                  onClick={() => selectChart(round, i)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => e.key === 'Enter' && selectChart(round, i)}
                >
                  <div className="chart-card-head">
                    <strong>Chart {i + 1}</strong>
                    <span className="muted small" title="path probability (product of step confidences)">
                      p≈{Math.exp(p.score).toFixed(2)}
                    </span>
                  </div>
                  {tbl ? <VegaChart spec={{ ...round.specifications[i], title: undefined }} rows={tbl} width={260} height={170} /> : <div className="muted">Load table “{round.tableName}” to render.</div>}
                  <ol className="mini-steps">
                    {p.steps.map((s) => (
                      <li key={s.step}>
                        <span className="muted">{s.step}:</span> {describeStep(s)}
                      </li>
                    ))}
                  </ol>
                </div>
              );
            })}
          </div>
        )}

        {!round && (
          <div className="empty card">
            <p>
              Pick a table on the left, describe the chart you want, and the model answers six sub-tasks one after another — columns, filters, aggregation,
              sorting, chart type and encoding — keeping several alternative paths alive. Each surviving path becomes a chart.
            </p>
            <p className="muted">Click a chart to inspect and edit its steps, or to fine-tune it in the configuration panel.</p>
          </div>
        )}
      </section>

      <aside className="detail">
        {!version || !selectedRound ? (
          <div className="muted pad">Select a chart to see its steps and settings.</div>
        ) : tableMismatch ? (
          <div className="muted pad">This chart belongs to table “{selectedRound.tableName}”. Load it to edit.</div>
        ) : (
          <>
            <div className="card">
              <div className="row between">
                <strong>{version.label}</strong>
                <div className="versions">
                  {versions.map((v, i) => (
                    <button key={i} className={i === currentVersion ? 'chip active' : 'chip'} title={v.label} onClick={() => {
                        setCurrentVersion(i);
                        setViewNonce((n) => n + 1);
                      }}>
                      v{i + 1}
                    </button>
                  ))}
                </div>
              </div>
              {table && <VegaChart spec={version.specification} rows={rows} width={380} height={240} />}
              <details>
                <summary className="small muted">Vega-Lite specification</summary>
                <pre className="code">{JSON.stringify(version.specification, null, 2)}</pre>
              </details>
            </div>
            {tableContext && (
              <StepsPanel
                key={`steps-${chartSelection?.roundId}-${chartSelection?.index}-${baseIdx}-${viewNonce}`}
                stepAnswers={version.stepAnswers}
                configured={version.source === 'configured'}
                tableContext={tableContext}
                tableName={selectedRound.tableName}
                utterance={selectedRound.utterance}
                onRegenerated={(stepAnswers, specification, editedStep) =>
                  addVersion({ label: `Regenerated after editing ${STEP_LABELS[STEP_NAMES[editedStep]].slice(4)}`, source: 'regenerated', stepAnswers, specification })
                }
              />
            )}
            {tableContext && (
              <ConfigPanel
                key={`cfg-${chartSelection?.roundId}-${chartSelection?.index}-${baseIdx}-${viewNonce}`}
                initial={version.configuration ?? specToConfig(version.specification)}
                tableContext={tableContext}
                onChange={(configuration) =>
                  addVersion({ label: 'Configured', source: 'configured', stepAnswers: version.stepAnswers, specification: configToSpec(configuration), configuration }, true)
                }
              />
            )}
          </>
        )}
      </aside>
    </main>
  );
}

/** Shows candidate_paths_1..6 as they arrive: each step's alternatives with their probability. */
function BeamProgress({ round }: { round: Round }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (round.status !== 'running') return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [round.status]);
  return (
    <div className="card beam">
      <div className="row between">
        <strong>Step-by-step search</strong>
        <span className="muted small">
          {round.status === 'running' ? `working on ${STEP_LABELS[STEP_NAMES[Math.min(round.candidatePaths.length, 5)]]} · ${((now - round.startedAt) / 1000).toFixed(0)} s` : `${round.retainedPaths.length} chart(s) retained`}
        </span>
      </div>
      <div className="beam-grid">
        {STEP_NAMES.map((name, i) => {
          const paths = round.candidatePaths[i];
          const options = new Map<string, number>();
          if (paths) {
            const total = paths.reduce((s, p) => s + Math.exp(p.score), 0) || 1;
            for (const p of paths) {
              const d = describeStep(p.steps[i]);
              options.set(d, (options.get(d) ?? 0) + Math.exp(p.score) / total);
            }
          }
          return (
            <div key={name} className={paths ? 'beam-step done' : round.status === 'running' && i === round.candidatePaths.length ? 'beam-step active' : 'beam-step'}>
              <div className="small strong">{STEP_LABELS[name]}</div>
              {paths ? (
                [...options.entries()]
                  .sort((a, b) => b[1] - a[1])
                  .map(([d, w]) => (
                    <div key={d} className="beam-opt" title={d}>
                      <div className="bar" style={{ width: `${Math.max(w * 100, 4)}%` }} />
                      <span>{d}</span>
                    </div>
                  ))
              ) : (
                <div className="muted small">{round.status === 'running' && i === round.candidatePaths.length ? 'thinking…' : '—'}</div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
