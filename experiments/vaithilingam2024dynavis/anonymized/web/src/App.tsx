import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ChartSpec, DataSummary, Dataset, EditContext, HandlerResult, Pipeline, StepTrace, Transform, Validation, WidgetBundle,
} from '../../shared/types';
import { post } from './api';
import { ChartView } from './components/ChartView';
import { DataTable, SummaryView, ValidationBadge } from './components/DataViews';
import { PipelinePanel } from './components/PipelinePanel';
import { WidgetPanel, defaultValues } from './components/WidgetPanel';
import {
  composePipeline, composeTransforms, executeTransforms, mergeIntoPipeline, selectActive, toggleStep,
} from './tools/pipeline';
import { decomposeProject, parseDataFile, saveProject } from './tools/project';

/** one entry of the r4 version history */
interface SpecVersion {
  spec: ChartSpec;
  validation: Validation | null;
  label: string;
}

/** a synthesized widget set: r10/r11 (+ r12) after an edit, or r14/r15 (+ r16) on request */
interface WidgetSet {
  origin: 'edit' | 'request';
  instruction: string;
  bundle: WidgetBundle;
  /** the spec the widgets were made for (r4_2 or r4_1); every execution starts from it */
  baseSpec: ChartSpec;
  values: Record<string, unknown>;
}

interface ChartResponse {
  spec: ChartSpec;
  validation: Validation;
  repair?: { errorText: string; spec: ChartSpec; validation: Validation };
  regenerate?: { spec: ChartSpec; validation: Validation };
  finalSpec: ChartSpec;
  finalValidation: Validation;
  trace: StepTrace[];
}

const EXAMPLES = ['Monthly revenue by region as a line chart', 'Total units per product', 'Price vs units, colored by product'];

export default function App() {
  const [dataset, setDataset] = useState<Dataset | null>(null); // r1
  const [summary, setSummary] = useState<DataSummary | null>(null); // r2
  const [query, setQuery] = useState(''); // r3
  const [versions, setVersions] = useState<SpecVersion[]>([]); // r4 history
  const [current, setCurrent] = useState(-1);
  const [generation, setGeneration] = useState<ChartResponse | null>(null); // r5, r17–r21
  const [editText, setEditText] = useState(''); // r8
  const [widgetText, setWidgetText] = useState(''); // r13
  const [editContext, setEditContext] = useState<EditContext | null>(null); // r9
  const [widgetSet, setWidgetSet] = useState<WidgetSet | null>(null);
  const [displaySpec, setDisplaySpec] = useState<ChartSpec | null>(null); // spec behind r6 / r31 (r4, r4_3, r24, r26)
  const [displayValidation, setDisplayValidation] = useState<Validation | null>(null);
  const [pipeline, setPipeline] = useState<Pipeline | null>(null); // r29
  const [derived, setDerived] = useState<Dataset | null>(null); // r30
  const [trace, setTrace] = useState<StepTrace[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [execBusy, setExecBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'summary' | 'data' | 'derived'>('summary');

  const log = useCallback((t: StepTrace | StepTrace[]) => setTrace((prev) => [...prev, ...(Array.isArray(t) ? t : [t])].slice(-60)), []);
  const run = useCallback(async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }, []);

  const currentVersion = versions[current] ?? null;

  const resetInteraction = () => {
    setWidgetSet(null);
    setPipeline(null);
    setDerived(null);
    setEditContext(null);
  };

  const pushVersion = (v: SpecVersion) => {
    setVersions((prev) => {
      const next = [...prev, v];
      setCurrent(next.length - 1);
      return next;
    });
  };

  // ---------- Process 1: r1 -> [tool_1 extract] -> r2_1 -> [model expand]~ -> r2_2
  const summarize = async (data: Dataset) => {
    const res = await post<{ profile: DataSummary; summary: DataSummary }>('/api/summary', { dataset: data });
    setSummary(res.summary);
    log([
      { process: 1, step: 'tool_1 extract → data profile (r2_1)', ok: true },
      { process: 1, step: 'model expand → enriched summary (r2_2)', ok: true },
    ]);
    return res.summary;
  };

  const loadDataset = (data: Dataset) =>
    run('Profiling data and asking the model to describe it…', async () => {
      setDataset(data);
      setSummary(null);
      setVersions([]);
      setCurrent(-1);
      setGeneration(null);
      setDisplaySpec(null);
      setDisplayValidation(null);
      resetInteraction();
      setTab('summary');
      await summarize(data);
    });

  const onUpload = async (file: File) => {
    const text = await file.text();
    if (/\.sysx\.json$/i.test(file.name) || text.includes('"system-x-project"')) return openProject(text);
    try {
      loadDataset(parseDataFile(file.name, text));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const loadSample = async () => {
    const text = await (await fetch('/sample-sales.csv')).text();
    loadDataset(parseDataFile('sample-sales.csv', text));
  };

  // ---------- Process 3: r7 -> [tool_5 decompose] -> r1 + r4_1 -> [tool_1 extract] -> [model expand]~ -> [tool_4 translate]
  const openProject = (text: string) =>
    run('Opening project…', async () => {
      const { dataset: data, spec } = decomposeProject(text);
      log({ process: 3, step: 'tool_5 decompose → dataset (r1) + spec (r4)', ok: true });
      setDataset(data);
      setSummary(null);
      setGeneration(null);
      resetInteraction();
      setVersions([]);
      await summarize(data);
      pushVersion({ spec, validation: null, label: 'opened from project' });
      setDisplaySpec(spec);
      setDisplayValidation(null);
      log({ process: 3, step: 'tool_4 translate → chart (r6)', ok: true });
    });

  // ---------- Process 2 (+ 6, 7 on invalid specs)
  const createChart = () =>
    run('Generating chart specification…', async () => {
      if (!dataset || !summary) return;
      const res = await post<ChartResponse>('/api/chart', { dataset, summary, query });
      setGeneration(res);
      log(res.trace);
      resetInteraction();
      pushVersion({ spec: res.finalSpec, validation: res.finalValidation, label: `"${query}"` });
      setDisplaySpec(res.finalSpec);
      setDisplayValidation(res.finalValidation);
      log({ process: 2, step: 'tool_4 translate → chart (r6)', ok: true });
    });

  // ---------- Process 4: r8 -> extract r9 -> model modify r4_2 -> evaluate r5_2 -> model generate r10+r11 -> tool_3 -> compose r12 -> translate
  const editChart = () =>
    run('Editing the chart and synthesizing widgets…', async () => {
      if (!dataset || !summary || !currentVersion) return;
      const res = await post<{ context: EditContext; spec: ChartSpec; validation: Validation; bundle: WidgetBundle }>('/api/edit', {
        dataset, summary, spec: currentVersion.spec, instruction: editText,
      });
      setEditContext(res.context);
      log([
        { process: 4, step: 'tool_2 extract → edit context (r9)', ok: true },
        { process: 4, step: 'model modify → edited spec (r4_2)', ok: true },
        { process: 4, step: 'tool_2 evaluate → validation (r5_2)', ok: res.validation.valid, detail: res.validation.errors.join('; ') },
        { process: 4, step: 'model generate → widgets + handler (r10_1, r11_1)', ok: true },
        { process: 4, step: 'tool_3 modify → sanitized code (r10_2, r11_2)', ok: true, detail: res.bundle.sanitizeNotes.join(' ') },
        { process: 4, step: 'tool_5 compose → widget panel (r12)', ok: true },
        { process: 4, step: 'tool_4 translate → chart (r6_2)', ok: true },
      ]);
      pushVersion({ spec: res.spec, validation: res.validation, label: `edit: "${editText}"` });
      setPipeline(null);
      setDerived(null);
      setWidgetSet({ origin: 'edit', instruction: editText, bundle: res.bundle, baseSpec: res.spec, values: defaultValues(res.bundle.widgets) });
      setDisplaySpec(res.spec);
      setDisplayValidation(res.validation);
      setEditText('');
    });

  // ---------- Process 5: r13 -> extract r9 -> model generate r14+r15 -> tool_3 -> compose r16
  const requestWidgets = () =>
    run('Synthesizing widgets…', async () => {
      if (!summary || !currentVersion) return;
      const res = await post<{ context: EditContext; bundle: WidgetBundle }>('/api/widgets', {
        summary, spec: currentVersion.spec, request: widgetText,
      });
      setEditContext(res.context);
      log([
        { process: 5, step: 'tool_2 extract → edit context (r9)', ok: true },
        { process: 5, step: 'model generate → widgets + handler (r14_1, r15_1)', ok: true },
        { process: 5, step: 'tool_3 modify → sanitized code (r14_2, r15_2)', ok: true, detail: res.bundle.sanitizeNotes.join(' ') },
        { process: 5, step: 'tool_5 compose → widget panel (r16)', ok: true },
      ]);
      setPipeline(null);
      setDerived(null);
      setWidgetSet({ origin: 'request', instruction: widgetText, bundle: res.bundle, baseSpec: currentVersion.spec, values: defaultValues(res.bundle.widgets) });
      setDisplaySpec(currentVersion.spec);
      setWidgetText('');
    });

  // ---------- Processes 8 / 9 / 10 / 11: widget event -> tool_5 execute -> (pipeline compose/modify -> tool_4 execute) -> translate
  const pipelineRef = useRef<Pipeline | null>(null);
  pipelineRef.current = pipeline;
  const execSeq = useRef(0);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);

  const executeWidget = async (ws: WidgetSet, widgetId: string, values: Record<string, unknown>) => {
    if (!dataset) return;
    const seq = ++execSeq.current;
    setExecBusy(true);
    try {
      const prev = pipelineRef.current;
      const others = prev ? composeTransforms({ steps: prev.steps.filter((s) => s.sourceWidget !== widgetId) }) : [];
      const res = await post<HandlerResult & { validation: Validation }>('/api/execute', {
        handler: ws.bundle.handler, spec: ws.baseSpec, event: { widgetId, value: values[widgetId], values }, dataset, pipeline: others,
      });
      if (seq !== execSeq.current) return; // a newer event superseded this one
      const proc = ws.origin === 'edit' ? 8 : 9;
      if (res.error) {
        setError(res.error);
        log({ process: proc, step: 'tool_5 execute handler', ok: false, detail: res.error });
        return;
      }
      if (res.transforms !== undefined) {
        // pipeline mode
        const first = !prev;
        const next: Pipeline = first ? composePipeline(res.transforms, widgetId) : mergeIntoPipeline(prev, res.transforms, widgetId);
        const all: Transform[] = composeTransforms(next); // r27_1* (first) or r32* (after merge)
        const table = await executeTransforms(dataset, all); // r30
        if (seq !== execSeq.current) return;
        setPipeline(next);
        setDerived(table);
        log(first
          ? [
              { process: 10, step: 'tool_5 execute → spec (r26) + transforms (r27*)', ok: true },
              { process: 10, step: 'tool_5 compose → pipeline (r29) + panel (r28)', ok: true },
              { process: 10, step: `tool_4 execute → derived table (r30, ${table.rows.length} rows)`, ok: true },
              { process: 10, step: 'tool_4 translate → chart (r31)', ok: true },
            ]
          : [
              { process: 11, step: 'tool_5 execute → spec (r26_2) + transforms (r27_2*)', ok: true },
              { process: 11, step: 'tool_5 modify → pipeline (r29_2)', ok: true },
              { process: 11, step: 'tool_5 compose → transforms (r32*)', ok: true },
              { process: 11, step: `tool_4 execute → derived table (r30_2, ${table.rows.length} rows)`, ok: true },
              { process: 11, step: 'tool_4 translate → chart (r31)', ok: true },
            ]);
      } else {
        log([
          { process: proc, step: `tool_5 execute → spec (${proc === 8 ? 'r4_3' : 'r24'})`, ok: true },
          { process: proc, step: 'tool_4 translate → chart', ok: true },
        ]);
      }
      setDisplaySpec(res.spec);
      setDisplayValidation(res.validation);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      if (seq === execSeq.current) setExecBusy(false);
    }
  };

  const onWidgetChange = (widgetId: string, value: unknown) => {
    if (!widgetSet) return;
    const values = { ...widgetSet.values, [widgetId]: value };
    const ws = { ...widgetSet, values };
    setWidgetSet(ws);
    if (debounce.current) clearTimeout(debounce.current);
    debounce.current = setTimeout(() => executeWidget(ws, widgetId, values), 180);
  };

  // ---------- Process 12: r33 toggle -> tool_5 select r34* -> tool_4 execute r30_3 -> translate
  const onToggleStep = (stepId: string) =>
    run('Re-running pipeline…', async () => {
      if (!dataset || !pipeline) return;
      const next = toggleStep(pipeline, stepId);
      const active = selectActive(next); // r34*
      const table = await executeTransforms(dataset, active); // r30_3
      setPipeline(next);
      setDerived(table);
      log([
        { process: 12, step: 'tool_5 select → active transforms (r34*)', ok: true },
        { process: 12, step: `tool_4 execute → derived table (r30_3, ${table.rows.length} rows)`, ok: true },
        { process: 12, step: 'tool_4 translate → chart (r31)', ok: true },
      ]);
    });

  const revertTo = (i: number) => {
    setCurrent(i);
    resetInteraction();
    setDisplaySpec(versions[i].spec);
    setDisplayValidation(versions[i].validation);
  };

  const resetWidgets = () => {
    if (!widgetSet) return;
    setWidgetSet({ ...widgetSet, values: defaultValues(widgetSet.bundle.widgets) });
    setPipeline(null);
    setDerived(null);
    setDisplaySpec(widgetSet.baseSpec);
  };

  const onSave = () => {
    if (!dataset || !displaySpec) return;
    // keep the pipeline so the saved project reproduces what is shown
    const active = pipeline ? selectActive(pipeline) : [];
    const own = ((displaySpec as { transform?: Transform[] }).transform ?? []);
    const spec = active.length ? { ...displaySpec, transform: [...active, ...own] } : displaySpec;
    saveProject(dataset, spec);
  };

  useEffect(() => {
    if (derived) setTab('derived');
  }, [derived]);

  const chartData = derived ?? dataset;
  const hasChart = !!currentVersion;

  return (
    <div className="app">
      <header>
        <h1>System X <span className="muted">chart studio</span></h1>
        <div className="header-actions">
          <label className="button">
            Upload CSV / JSON / project
            <input type="file" accept=".csv,.json" hidden onChange={(e) => e.target.files?.[0] && onUpload(e.target.files[0])} />
          </label>
          <button onClick={loadSample}>Load sample data</button>
          <button onClick={onSave} disabled={!displaySpec}>Save project</button>
        </div>
      </header>

      {(busy || error) && (
        <div className={`status ${error ? 'status-error' : ''}`}>
          {busy && <span className="spinner" />} {error ?? busy}
          {error && <button className="link" onClick={() => setError(null)}>dismiss</button>}
        </div>
      )}

      <main>
        {/* Left: data (r1, r2, r30) */}
        <section className="panel left">
          <h2>Data</h2>
          {!dataset && <div className="placeholder">Upload a CSV or JSON file, open a saved project, or load the sample data.</div>}
          {dataset && (
            <>
              <div className="tabs">
                <button className={tab === 'summary' ? 'active' : ''} onClick={() => setTab('summary')}>Summary</button>
                <button className={tab === 'data' ? 'active' : ''} onClick={() => setTab('data')}>Table</button>
                {derived && <button className={tab === 'derived' ? 'active' : ''} onClick={() => setTab('derived')}>Transformed</button>}
              </div>
              <div className="muted small">{dataset.name} · {dataset.rows.length} rows · {dataset.columns.length} columns</div>
              {tab === 'summary' && (summary ? <SummaryView summary={summary} /> : <div className="muted">Summarizing…</div>)}
              {tab === 'data' && <DataTable data={dataset} />}
              {tab === 'derived' && derived && <DataTable data={derived} />}
            </>
          )}
        </section>

        {/* Center: request (r3) and chart (r6 / r31) */}
        <section className="panel center">
          <div className="query">
            <textarea
              placeholder={dataset ? 'Describe the chart you want, e.g. "monthly revenue by region"' : 'Load data first'}
              value={query}
              disabled={!summary || !!busy}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && (e.metaKey || e.ctrlKey) && query.trim() && createChart()}
            />
            <button className="primary" disabled={!summary || !query.trim() || !!busy} onClick={createChart}>Create chart</button>
          </div>
          {summary && !hasChart && (
            <div className="examples">
              {EXAMPLES.map((ex) => <button key={ex} className="chip" onClick={() => setQuery(ex)}>{ex}</button>)}
            </div>
          )}

          <div className={`chart-box ${execBusy ? 'busy' : ''}`}>
            <ChartView spec={displaySpec} data={chartData} />
          </div>
          <ValidationBadge v={displayValidation} />

          {generation && (generation.repair || generation.regenerate) && (
            <details className="repair-log" open>
              <summary>Automatic repair</summary>
              <div className="small">First attempt failed validation (r5):</div>
              <pre>{generation.repair?.errorText}</pre>
              {generation.repair && (
                <div className="small">Repaired spec (r18): {generation.repair.validation.valid ? '✓ valid' : `✗ ${generation.repair.validation.errors.join('; ')}`}</div>
              )}
              {generation.regenerate && (
                <div className="small">Regenerated spec (r20): {generation.regenerate.validation.valid ? '✓ valid' : `✗ ${generation.regenerate.validation.errors.join('; ')}`}</div>
              )}
            </details>
          )}

          {versions.length > 0 && (
            <div className="versions">
              <h3>Versions</h3>
              <ol>
                {versions.map((v, i) => (
                  <li key={i} className={i === current ? 'current' : ''}>
                    <button className="link" onClick={() => revertTo(i)}>{v.label}</button>
                    {v.validation && !v.validation.valid && <span className="bad small"> (invalid)</span>}
                  </li>
                ))}
              </ol>
            </div>
          )}

          {displaySpec && (
            <details className="spec">
              <summary>Specification shown</summary>
              <pre>{JSON.stringify(displaySpec, null, 2)}</pre>
            </details>
          )}
        </section>

        {/* Right: edit (r8), widget request (r13), widgets (r12/r16), pipeline (r28) */}
        <section className="panel right">
          <h2>Edit</h2>
          <textarea
            placeholder={hasChart ? 'Change the chart, e.g. "make bars orange and sort descending"' : 'Create a chart first'}
            value={editText}
            disabled={!hasChart || !!busy}
            onChange={(e) => setEditText(e.target.value)}
          />
          <button className="primary" disabled={!hasChart || !editText.trim() || !!busy} onClick={editChart}>Apply edit</button>

          <h2>Controls</h2>
          <textarea
            placeholder={hasChart ? 'Ask for controls, e.g. "let me filter by region and change the color"' : 'Create a chart first'}
            value={widgetText}
            disabled={!hasChart || !!busy}
            onChange={(e) => setWidgetText(e.target.value)}
          />
          <button disabled={!hasChart || !widgetText.trim() || !!busy} onClick={requestWidgets}>Add controls</button>

          {widgetSet && (
            <div className="widgets-box">
              <div className="widgets-head">
                <span className="small">
                  {widgetSet.origin === 'edit' ? 'Fine-tune your edit' : 'Requested controls'}: <em>{widgetSet.instruction}</em>
                </span>
                <button className="link" onClick={resetWidgets}>reset</button>
              </div>
              <WidgetPanel widgets={widgetSet.bundle.widgets} values={widgetSet.values} busy={execBusy} onChange={onWidgetChange} />
              <details>
                <summary className="small">Widget code</summary>
                <pre>{JSON.stringify(widgetSet.bundle.widgets, null, 1)}</pre>
                <pre>{widgetSet.bundle.handler}</pre>
                {widgetSet.bundle.sanitizeNotes.length > 0 && <div className="small muted">Sanitizer: {widgetSet.bundle.sanitizeNotes.join(' ')}</div>}
              </details>
            </div>
          )}

          {pipeline && (
            <div className="pipeline-box">
              <h3>Data pipeline</h3>
              <PipelinePanel pipeline={pipeline} onToggle={onToggleStep} />
            </div>
          )}

          {editContext && (
            <details>
              <summary className="small">Edit context (r9)</summary>
              <pre>{JSON.stringify({ referencedFields: editContext.referencedFields, mark: editContext.mark }, null, 1)}</pre>
            </details>
          )}

          <details className="trace">
            <summary className="small">Step trace ({trace.length})</summary>
            <ol>
              {trace.map((t, i) => (
                <li key={i} className={t.ok ? '' : 'bad'}>
                  <span className="proc">P{t.process}</span> {t.step}
                  {t.detail && <div className="muted small">{t.detail}</div>}
                </li>
              ))}
            </ol>
          </details>
        </section>
      </main>
    </div>
  );
}
