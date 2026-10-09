// Processes 1–4: generate candidate charts, select & inspect, edit intermediate answers, edit configuration.
import { useEffect, useMemo, useRef, useState } from 'react';
import Papa from 'papaparse';
import { configToSpec, specToConfig } from '../shared/config.ts';
import { SUBTASKS, formatAnswer } from '../shared/subtasks.ts';
import { extractTableContext, rowsToTable } from '../shared/tableContext.ts';
import type { ChartConfig, RetainedCandidate, StepAnswers, SubtaskId, Table, TableContext, VegaLiteSpec } from '../shared/types.ts';
import { getJSON, postStream } from './api.ts';
import { VegaChart } from './components/VegaChart.tsx';
import { ConfigEditor, StepEditor } from './components/editors.tsx';
import { SpecView } from './components/SpecView.tsx';

interface StepEvent {
  type: 'step';
  index: number;
  subtask: SubtaskId;
  label: string;
  paths: { answers: Partial<StepAnswers>; logProb: number; summary: string }[];
}

/** One round of process 1 (kept so earlier rounds stay available after rephrasing). */
interface Round {
  id: number;
  utterance: string;
  tableId: string;
  trace: StepEvent[];
  status: string;
  retained: RetainedCandidate[];
  state: 'running' | 'done' | 'error' | 'cancelled';
  error?: string;
}

/** A version of the chart in the detail view (chart_1 → chart_2 → chart_3 …). */
interface Version {
  kind: 'generated' | 'regenerated' | 'configured';
  label: string;
  answers: StepAnswers;
  stepProbs: Partial<Record<SubtaskId, number>>;
  spec: VegaLiteSpec;
}

interface Detail {
  versions: Version[];
  current: number;
}

const pct = (p: number | undefined) => (p === undefined ? '' : `${Math.round(p * 100)}%`);

export function ChartWorkbench() {
  const [tables, setTables] = useState<Table[]>([]);
  const [table, setTable] = useState<Table | null>(null);
  const ctx = useMemo<TableContext | null>(() => (table ? extractTableContext(table) : null), [table]); // tool_2 extract
  const [utterance, setUtterance] = useState('');
  const [rounds, setRounds] = useState<Round[]>([]);
  const [activeRound, setActiveRound] = useState<number | null>(null);
  const [selection, setSelection] = useState<number | null>(null); // chart_selection_1
  const [details, setDetails] = useState<Record<string, Detail>>({});
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    getJSON<Table[]>('/api/tables').then((t) => {
      setTables(t);
      setTable(t[0] ?? null);
    });
  }, []);

  const round = rounds.find((r) => r.id === activeRound) ?? null;
  const running = rounds.some((r) => r.state === 'running');
  const updateRound = (id: number, patch: (r: Round) => Partial<Round>) => setRounds((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch(r) } : r)));

  // ── Process 1: generate candidate charts (and the rephrase loop) ──
  async function generate() {
    if (!ctx || !table || !utterance.trim()) return;
    const id = Date.now();
    const r: Round = { id, utterance: utterance.trim(), tableId: table.id, trace: [], status: 'Starting…', retained: [], state: 'running' };
    setRounds((rs) => [...rs, r]);
    setActiveRound(id);
    setSelection(null);
    const ac = new AbortController();
    abortRef.current = ac;
    try {
      await postStream(
        '/api/generate',
        { tableContext: ctx, utterance: r.utterance, k: 3 },
        (e) => {
          if (e.type === 'status') updateRound(id, () => ({ status: e.message }));
          if (e.type === 'step') updateRound(id, (x) => ({ trace: [...x.trace, e] }));
          if (e.type === 'done') updateRound(id, () => ({ retained: e.retained, state: 'done', status: '' }));
          if (e.type === 'error') updateRound(id, () => ({ state: 'error', error: e.message }));
        },
        ac.signal,
      );
    } catch (e: any) {
      updateRound(id, () => (ac.signal.aborted ? { state: 'cancelled' } : { state: 'error', error: e.message }));
    }
  }

  function loadCsv(file: File) {
    Papa.parse<Record<string, unknown>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: (res) => {
        const t = rowsToTable(`upload-${Date.now()}`, file.name.replace(/\.csv$/i, ''), res.meta.fields ?? [], res.data);
        setTables((ts) => [...ts, t]);
        setTable(t);
      },
    });
  }

  // ── Process 2: select a chart → detail view ──
  const detailKey = round && selection !== null ? `${round.id}-${selection}` : null;
  const detail = detailKey ? details[detailKey] : null;
  function selectChart(i: number) {
    if (!round) return;
    const key = `${round.id}-${i}`;
    const c = round.retained[i];
    setSelection(i);
    setDetails((d) => (d[key] ? d : { ...d, [key]: { versions: [{ kind: 'generated', label: `Candidate ${i + 1}`, answers: c.answers, stepProbs: c.stepProbs, spec: c.spec }], current: 0 } }));
  }
  const pushVersion = (v: Version, replaceCurrent = false) =>
    detailKey &&
    setDetails((d) => {
      const cur = d[detailKey];
      const versions = replaceCurrent ? cur.versions.map((x, i) => (i === cur.current ? v : x)) : [...cur.versions.slice(0, cur.current + 1), v];
      return { ...d, [detailKey]: { versions, current: replaceCurrent ? cur.current : versions.length - 1 } };
    });

  const roundTable = round ? tables.find((t) => t.id === round.tableId) ?? table : table;
  const roundCtx = useMemo(() => (roundTable ? extractTableContext(roundTable) : null), [roundTable]);

  return (
    <div className="workbench">
      <aside className="sidebar">
        <section>
          <h3>Data table</h3>
          <select value={table?.id ?? ''} onChange={(e) => setTable(tables.find((t) => t.id === e.target.value) ?? null)}>
            {tables.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.rows.length} rows)
              </option>
            ))}
          </select>
          <label className="upload">
            Upload CSV…
            <input type="file" accept=".csv,text/csv" onChange={(e) => e.target.files?.[0] && loadCsv(e.target.files[0])} />
          </label>
          {ctx && (
            <div className="context">
              <div className="muted small">Table context ({ctx.rowCount} rows)</div>
              {ctx.columns.map((c) => (
                <div key={c.name} className="ctx-col" title={`e.g. ${c.samples.join(', ')}`}>
                  <span className={`type type-${c.type}`}>{c.type[0].toUpperCase()}</span>
                  <span>{c.name}</span>
                  <span className="muted small">{c.min !== undefined ? `${c.min} – ${c.max}` : `${c.distinct} values`}</span>
                </div>
              ))}
            </div>
          )}
        </section>
        {rounds.length > 0 && (
          <section>
            <h3>Requests</h3>
            {rounds.map((r, i) => (
              <button
                key={r.id}
                className={`round ${r.id === activeRound ? 'on' : ''}`}
                onClick={() => {
                  setActiveRound(r.id);
                  setSelection(null);
                }}
              >
                <span className="muted small">#{i + 1} · {r.state === 'running' ? 'running' : r.state === 'done' ? `${r.retained.length} charts` : r.state}</span>
                <span>{r.utterance}</span>
              </button>
            ))}
          </section>
        )}
      </aside>

      <main className="main">
        <section className="request">
          <textarea
            value={utterance}
            placeholder="Describe the chart you want, e.g. “how are the products doing?”"
            onChange={(e) => setUtterance(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) generate();
            }}
            rows={2}
          />
          <div className="request-actions">
            {running ? (
              <button className="secondary" onClick={() => abortRef.current?.abort()}>
                Cancel
              </button>
            ) : (
              <button className="primary" disabled={!ctx || !utterance.trim()} onClick={generate}>
                {rounds.length ? 'Generate again' : 'Generate charts'}
              </button>
            )}
            <span className="muted small">{rounds.length ? 'Rephrase the request and generate again until a chart fits.' : '⌘/Ctrl + Enter'}</span>
          </div>
        </section>

        {round && <BeamTrace round={round} />}

        {round?.state === 'done' && roundTable && (
          <section>
            <h3>Candidate charts <span className="muted small">top {round.retained.length} by beam probability — click one to inspect</span></h3>
            <div className="candidates">
              {round.retained.map((c, i) => (
                <button key={i} className={`candidate ${selection === i ? 'on' : ''}`} onClick={() => selectChart(i)}>
                  <div className="candidate-head">
                    <strong>#{i + 1}</strong>
                    <span className="prob">p = {Math.exp(c.logProb).toFixed(3)}</span>
                  </div>
                  <VegaChart spec={c.spec} rows={roundTable.rows} width={260} height={170} />
                  <div className="muted small summary">{c.answers.chartType} · {formatAnswer('aggregation', c.answers.aggregation)} · {formatAnswer('filters', c.answers.filters)} · {formatAnswer('sort', c.answers.sort)}</div>
                </button>
              ))}
            </div>
          </section>
        )}

        {detail && round && roundTable && roundCtx && (
          <DetailView
            key={detailKey}
            detail={detail}
            table={roundTable}
            ctx={roundCtx}
            utterance={round.utterance}
            onVersion={pushVersion}
            onGoto={(i) => detailKey && setDetails((d) => ({ ...d, [detailKey]: { ...d[detailKey], current: i } }))}
          />
        )}
      </main>
    </div>
  );
}

function BeamTrace({ round }: { round: Round }) {
  const [open, setOpen] = useState(true);
  useEffect(() => setOpen(round.state !== 'done'), [round.state, round.id]);
  return (
    <section className="trace">
      <h3 onClick={() => setOpen(!open)} className="clickable">
        {open ? '▾' : '▸'} Stepwise generation <span className="muted small">“{round.utterance}”</span>
      </h3>
      {open && (
        <div className="steps">
          {SUBTASKS.map((s, i) => {
            const ev = round.trace.find((t) => t.index === i);
            const pending = !ev && round.state === 'running' && round.trace.length === i;
            return (
              <div key={s.id} className={`step ${ev ? 'done' : pending ? 'pending' : ''}`}>
                <div className="step-label">{s.label}</div>
                <div className="step-paths">
                  {ev ? (
                    [...new Set(ev.paths.map((p) => p.summary))].slice(0, 4).map((sum) => (
                      <span key={sum} className="pill">
                        {sum}
                      </span>
                    ))
                  ) : pending ? (
                    <span className="spinner">{round.status || 'model_1 is answering…'}</span>
                  ) : (
                    <span className="muted">—</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {round.state === 'error' && <div className="error">Generation failed: {round.error}. Rephrase the request and try again.</div>}
      {round.state === 'cancelled' && <div className="muted">Cancelled.</div>}
    </section>
  );
}

function DetailView({
  detail,
  table,
  ctx,
  utterance,
  onVersion,
  onGoto,
}: {
  detail: Detail;
  table: Table;
  ctx: TableContext;
  utterance: string;
  onVersion: (v: Version, replace?: boolean) => void;
  onGoto: (i: number) => void;
}) {
  const v = detail.versions[detail.current];
  const [tab, setTab] = useState<'answers' | 'config' | 'spec'>('answers');
  // ── Process 3 state ──
  const [editing, setEditing] = useState<SubtaskId | null>(null); // step_selection_1
  const [draft, setDraft] = useState<StepAnswers | null>(null); // step_answers_2
  const [regen, setRegen] = useState<{ from: number; answers: Partial<StepAnswers>; status: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // ── Process 4 state ── configuration_1 is translated from the current specification
  const config = useMemo<ChartConfig>(() => specToConfig(v.spec, ctx), [v.spec, ctx]);

  async function regenerate() {
    if (!editing || !draft) return;
    const from = SUBTASKS.findIndex((s) => s.id === editing);
    const edited = editing;
    setError(null);
    const prefix = Object.fromEntries(SUBTASKS.slice(0, from + 1).map((s) => [s.id, draft[s.id]])) as Partial<StepAnswers>; // retained_prefix_1
    setRegen({ from, answers: prefix, status: 'Starting…' });
    try {
      await postStream('/api/regenerate', { tableContext: ctx, utterance, answers: draft, editedStep: edited }, (e) => {
        if (e.type === 'status') setRegen((r) => r && { ...r, status: e.message });
        if (e.type === 'step') setRegen((r) => r && { ...r, answers: e.paths[0].answers });
        if (e.type === 'error') setError(e.message);
        if (e.type === 'done') {
          const label = SUBTASKS[from].label.slice(3);
          onVersion({ kind: 'regenerated', label: `Edited ${label.toLowerCase()}`, answers: e.answers, stepProbs: e.stepProbs, spec: e.spec });
          setEditing(null);
          setDraft(null);
        }
      });
    } catch (e: any) {
      setError(e.message);
    }
    setRegen(null);
  }

  function changeConfig(c: ChartConfig) {
    const spec = configToSpec(c, ctx); // tool_2 translate → specification_3
    onVersion({ ...v, kind: 'configured', label: 'Configured', spec }, v.kind === 'configured');
  }

  const shown: Partial<StepAnswers> = regen ? regen.answers : draft ?? v.answers;

  return (
    <section className="detail">
      <div className="detail-head">
        <h3>Detail view</h3>
        <div className="versions">
          {detail.versions.map((x, i) => (
            <button key={i} className={`version ${i === detail.current ? 'on' : ''}`} onClick={() => onGoto(i)} title={x.kind}>
              v{i + 1} · {x.label}
            </button>
          ))}
        </div>
      </div>
      <div className="detail-body">
        <div className={`detail-chart ${regen ? 'stale' : ''}`}>
          <VegaChart spec={v.spec} rows={table.rows} width={520} height={340} />
          {regen && <div className="overlay">Regenerating… {regen.status}</div>}
        </div>
        <div className="detail-side">
          <div className="tabs">
            <button className={tab === 'answers' ? 'on' : ''} onClick={() => setTab('answers')}>
              Step answers
            </button>
            <button className={tab === 'config' ? 'on' : ''} onClick={() => setTab('config')}>
              Configuration
            </button>
            <button className={tab === 'spec' ? 'on' : ''} onClick={() => setTab('spec')}>
              Specification
            </button>
          </div>

          {tab === 'answers' && (
            <div className="answers">
              {v.kind === 'configured' && <div className="note">This version was edited directly. Editing a step regenerates from the model answers shown here.</div>}
              {SUBTASKS.map((s, i) => {
                const isEditing = editing === s.id;
                const regenerating = regen && i > regen.from && !(s.id in regen.answers);
                return (
                  <div key={s.id} className={`answer ${isEditing ? 'editing' : ''} ${draft && editing && i > SUBTASKS.findIndex((x) => x.id === editing) ? 'will-regen' : ''}`}>
                    <div className="answer-head">
                      <span className="step-label">{s.label}</span>
                      {!isEditing && <span className="answer-value">{regenerating ? <span className="spinner">regenerating…</span> : formatAnswer(s.id, (shown as any)[s.id])}</span>}
                      {!draft && !regen && v.stepProbs[s.id] !== undefined && <span className="prob">{pct(v.stepProbs[s.id])}</span>}
                      {!editing && !regen && (
                        <button
                          className="small"
                          onClick={() => {
                            setEditing(s.id);
                            setDraft(structuredClone(v.answers));
                            setError(null);
                          }}
                        >
                          Edit
                        </button>
                      )}
                    </div>
                    {isEditing && draft && !regen && (
                      <div className="answer-editor">
                        <StepEditor step={s.id} answers={draft} ctx={ctx} onChange={setDraft} />
                        <div className="row">
                          <button className="primary small" onClick={regenerate}>
                            {i === SUBTASKS.length - 1 ? 'Apply' : 'Apply & regenerate following steps'}
                          </button>
                          <button
                            className="small secondary"
                            onClick={() => {
                              setEditing(null);
                              setDraft(null);
                            }}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
              {error && <div className="error">{error}</div>}
            </div>
          )}

          {tab === 'config' && (
            <>
              <div className="note">Direct edits re-render immediately without asking the model.</div>
              <ConfigEditor config={config} ctx={ctx} onChange={changeConfig} />
            </>
          )}

          {tab === 'spec' && <SpecView spec={v.spec} />}
        </div>
      </div>
    </section>
  );
}
