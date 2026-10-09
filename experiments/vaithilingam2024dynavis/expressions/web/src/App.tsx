import { useCallback, useMemo, useRef, useState } from "react";
import Papa from "papaparse";
import type {
  ChartSpec,
  DataSummary,
  DataTransform,
  Dataset,
  StepTrace,
  Validation,
  Widget,
  WidgetEvent,
  WidgetTransformMapping,
} from "../../shared/types";
import { extractChartContext, makeDataset, normalizeSpec, validateSpec } from "../../shared/tools";
import { checkTransform, executeTransforms, orderTransforms, selectEnabled, updateMapping } from "../../shared/transforms";
import { createChart, editChart, importSpec, requestWidget, summarizeDataset, type ChartResult, type Trace } from "./pipeline";
import { runCallback } from "./runtime/callbackRunner";
import { ChartView, renderableSpec } from "./components/ChartView";
import { WidgetView } from "./components/WidgetView";
import { TransformsPanel } from "./components/TransformsPanel";
import { DataTable } from "./components/DataTable";
import { SummaryPanel } from "./components/SummaryPanel";
import { TracePanel } from "./components/TracePanel";

const SAMPLES = [
  { label: "Coffee shop sales (CSV)", url: "/samples/coffee_sales.csv", kind: "data" as const },
  { label: "Weather stations (CSV)", url: "/samples/weather.csv", kind: "data" as const },
  { label: "Bar chart spec (import)", url: "/samples/fruit_spec.json", kind: "spec" as const },
];

interface SpecVersion {
  label: string;
  spec: ChartSpec;
  validation?: Validation;
  note?: string;
}

type Tab = "data" | "transformed" | "spec" | "trace";

export default function App() {
  const [dataset, setDataset] = useState<Dataset | null>(null);
  const [summary, setSummary] = useState<DataSummary | null>(null);
  const [enriching, setEnriching] = useState(false);
  const [chartPrompt, setChartPrompt] = useState("");
  // chart_spec_1 / chart_spec_2: the committed spec (latest version).
  const [baseSpec, setBaseSpec] = useState<ChartSpec | null>(null);
  const [history, setHistory] = useState<SpecVersion[]>([]);
  const [lastAttempts, setLastAttempts] = useState<ChartResult["attempts"]>([]);
  // chart_spec_3 / requested_widget_chart_spec_1 / transform_chart_spec: spec after widget callbacks.
  const [renderSpec, setRenderSpec] = useState<ChartSpec | null>(null);
  const [widgets, setWidgets] = useState<Widget[]>([]);
  const [mapping, setMapping] = useState<WidgetTransformMapping>({});
  const [trace, setTrace] = useState<StepTrace[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [refineMode, setRefineMode] = useState<"edit" | "widget">("edit");
  const [refinePrompt, setRefinePrompt] = useState("");
  const [tab, setTab] = useState<Tab>("data");

  const widgetsRef = useRef<Widget[]>([]);
  const mappingRef = useRef<WidgetTransformMapping>({});
  const applySeq = useRef(0);

  const commitWidgets = (ws: Widget[]) => {
    widgetsRef.current = ws;
    setWidgets(ws);
  };
  const commitMapping = (m: WidgetTransformMapping) => {
    mappingRef.current = m;
    setMapping(m);
  };

  const log: Trace = useCallback((process, step, actor, status, detail) => {
    setTrace((prev) => {
      const next = prev.slice(-300);
      const i = next.findIndex((t) => t.process === process && t.step === step && t.status === "running");
      const entry: StepTrace = { process, step, actor, status, detail, at: Date.now() };
      if (i >= 0) next[i] = entry;
      else next.push(entry);
      return next;
    });
  }, []);

  // ---------------------------------------------------------------- derived: P10–P12 tool_5 compose/select + tool_4 execute
  const ordered = useMemo(() => orderTransforms(mapping, widgets.map((w) => w.id)), [mapping, widgets]);
  const { transformedRows, transformError } = useMemo(() => {
    if (!dataset) return { transformedRows: [], transformError: null };
    try {
      return { transformedRows: executeTransforms(dataset.rows, selectEnabled(ordered)), transformError: null };
    } catch (e) {
      return { transformedRows: dataset.rows, transformError: (e as Error).message };
    }
  }, [dataset, ordered]);
  const transformedColumns = useMemo(() => Object.keys(transformedRows[0] ?? {}), [transformedRows]);
  const shownSpec = renderSpec ?? baseSpec;

  // ---------------------------------------------------------------- loading data (P1) and importing specs (P3)

  function resetChart() {
    setBaseSpec(null);
    setRenderSpec(null);
    setHistory([]);
    setLastAttempts([]);
    commitWidgets([]);
    commitMapping({});
  }

  async function runSummary(ds: Dataset, p: number) {
    setEnriching(true);
    try {
      const s2 = await summarizeDataset(ds, log, setSummary, p);
      setSummary(s2);
      if (!s2.expanded) setNotice("The model could not enrich the summary; showing the statistical profile only.");
      return s2;
    } finally {
      setEnriching(false);
    }
  }

  async function loadDataset(ds: Dataset) {
    setError(null);
    setNotice(null);
    resetChart();
    setDataset(ds);
    setSummary(null);
    setTab("data");
    setBusy("Summarizing data…");
    try {
      await runSummary(ds, 1);
    } finally {
      setBusy(null);
    }
  }

  async function loadImportedSpec(json: unknown) {
    setError(null);
    setNotice(null);
    setBusy("Importing spec…");
    try {
      const { dataset: ds, spec } = await importSpec(json, log);
      resetChart();
      setDataset(ds);
      setSummary(null);
      setChartPrompt("");
      await runSummary(ds, 3);
      log(3, "render chart (chart_1)", "tool_4 translate", "done");
      setBaseSpec(spec);
      setHistory([{ label: "chart_spec_1 (imported)", spec }]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function onFile(file: File, as: "data" | "spec") {
    const text = await file.text();
    try {
      if (as === "spec") return loadImportedSpec(JSON.parse(text));
      if (/\.json$/i.test(file.name)) {
        const json = JSON.parse(text);
        if (!Array.isArray(json)) {
          // An object is treated as an exported chart spec with inline data.
          return loadImportedSpec(json);
        }
        return loadDataset(makeDataset(file.name.replace(/\.\w+$/, ""), json));
      }
      const parsed = Papa.parse<Record<string, unknown>>(text, { header: true, skipEmptyLines: true, delimiter: /\.tsv$/i.test(file.name) ? "\t" : "" });
      return loadDataset(makeDataset(file.name.replace(/\.\w+$/, ""), parsed.data));
    } catch (e) {
      setError(`Could not read ${file.name}: ${(e as Error).message}`);
    }
  }

  async function loadSample(s: (typeof SAMPLES)[number]) {
    const res = await fetch(s.url);
    const blob = new File([await res.blob()], s.url.split("/").pop()!);
    return onFile(blob, s.kind);
  }

  // ---------------------------------------------------------------- P2 (+P6, P7)

  async function onCreateChart(e?: React.FormEvent) {
    e?.preventDefault();
    if (!dataset || !summary || !chartPrompt.trim()) return;
    setError(null);
    setNotice(null);
    setBusy("Writing chart spec…");
    try {
      const result = await createChart(dataset, summary, chartPrompt.trim(), log);
      setLastAttempts(result.attempts);
      if (!result.validation.valid) {
        setError(`No valid chart after repair and retry: ${result.validation.errors.join("; ")}`);
        setTab("spec");
        return;
      }
      resetChart();
      setLastAttempts(result.attempts);
      log(2, "render chart (chart_1)", "tool_4 translate", "done");
      setBaseSpec(result.spec);
      setHistory([{ label: "chart_spec_1", spec: result.spec, validation: result.validation, note: result.explanation }]);
      if (result.attempts.length > 1) setNotice(`The first spec was invalid; used ${result.attempts[result.attempts.length - 1].label}.`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  // ---------------------------------------------------------------- P4 / P5

  async function onRefine(e: React.FormEvent) {
    e.preventDefault();
    if (!dataset || !summary || !baseSpec || !refinePrompt.trim()) return;
    setError(null);
    setNotice(null);
    const prompt = refinePrompt.trim();
    try {
      if (refineMode === "edit") {
        setBusy("Editing chart and building a widget…");
        const out = await editChart(dataset, summary, baseSpec, prompt, log);
        const label = `chart_spec_${history.length + 1}`;
        setHistory((h) => [...h, { label, spec: out.spec, validation: out.validation, note: `${prompt} — ${out.explanation}` }]);
        setBaseSpec(out.spec);
        const ws = out.widget ? [...widgetsRef.current, out.widget] : widgetsRef.current;
        commitWidgets(ws);
        log(4, `render chart (${label})`, "tool_4 translate", "done");
        if (out.widgetError) setNotice(`Chart edited, but the widget could not be built: ${out.widgetError}`);
        await applyWidgets(ws, out.spec);
      } else {
        setBusy("Building widget…");
        const w = await requestWidget(dataset, summary, baseSpec, prompt, log);
        commitWidgets([...widgetsRef.current, w]);
      }
      setRefinePrompt("");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  // ---------------------------------------------------------------- P8–P11: widget events

  async function applyWidgets(ws: Widget[], base: ChartSpec | null = baseSpec, firedId?: string) {
    if (!base || !summary || !dataset) return;
    const seq = ++applySeq.current;
    const ctx = { columns: extractChartContext(base, summary).columns };
    let spec = base;
    let m = mappingRef.current;
    const errors: Record<string, string | undefined> = {};
    const asNames: string[] = [];
    for (const w of ws) {
      if (!w.active) continue;
      const fired = w.id === firedId;
      // Which design process this event belongs to: 8/9 change the spec, 10/11 emit data transforms.
      const proc = (r?: { transforms?: unknown }) =>
        r && r.transforms !== undefined ? (mappingRef.current[w.id] ? 11 : 10) : w.kind === "requested" ? 9 : 8;
      try {
        const r = await runCallback(w.callback, w.values, spec, ctx);
        if (fired) log(proc(r), `run callback of "${w.title}" (widget_event)`, "tool_5 execute", "done");
        if (r && r.spec !== undefined) {
          const s = normalizeSpec(r.spec);
          const v = validateSpec(s, summary, asNames.concat(collectAs(m)));
          if (v.valid) spec = s;
          else errors[w.id] = `Callback returned an invalid spec: ${v.errors[0]}`;
        }
        if (r && r.transforms !== undefined) {
          if (!Array.isArray(r.transforms)) throw new Error("Callback returned transforms that are not a list.");
          const cols = [...dataset.columns, ...asNames];
          const good: DataTransform[] = [];
          for (const t of r.transforms) {
            const problem = checkTransform(t, cols);
            if (problem) errors[w.id] = `Ignored transform: ${problem}`;
            else {
              good.push(t);
              if ("as" in t && t.as) asNames.push(t.as);
              if (t.type === "aggregate") asNames.push(t.as ?? (t.op === "count" ? "count" : `${t.op}_${t.field}`));
            }
          }
          const existed = !!m[w.id];
          m = updateMapping(m, w.id, good);
          if (fired) {
            log(existed ? 11 : 10, `update transforms of "${w.title}" (widget_transform_mapping)`, existed ? "tool_5 modify" : "tool_5 compose", "done", `${good.length} transform(s)`);
            log(existed ? 11 : 10, "order transforms (ordered_transforms)", "tool_5 compose", "done");
            log(existed ? 11 : 10, "run transforms on dataset (transformed_data)", "tool_4 execute", "done");
          }
        }
        if (fired) log(proc(r), "render chart", "tool_4 translate", "done");
      } catch (e) {
        errors[w.id] = (e as Error).message;
        if (fired) log(proc(), `run callback of "${w.title}"`, "tool_5 execute", "failed", (e as Error).message);
      }
    }
    if (seq !== applySeq.current) return; // a newer event superseded this one
    commitMapping(m);
    setRenderSpec(spec === base ? null : spec);
    commitWidgets(widgetsRef.current.map((w) => ({ ...w, error: errors[w.id] })));
  }

  function onWidgetEvent(ev: WidgetEvent) {
    const ws = widgetsRef.current.map((w) => (w.id === ev.widgetId ? { ...w, active: true, values: ev.values } : w));
    commitWidgets(ws);
    void applyWidgets(ws, baseSpec, ev.widgetId);
  }

  function onRemoveWidget(id: string) {
    const ws = widgetsRef.current.filter((w) => w.id !== id);
    const { [id]: _drop, ...rest } = mappingRef.current;
    commitMapping(rest);
    commitWidgets(ws);
    void applyWidgets(ws);
  }

  // ---------------------------------------------------------------- P12: toggle a transform

  function onToggleTransform(widgetId: string, index: number, enabled: boolean) {
    const m = mappingRef.current;
    commitMapping({ ...m, [widgetId]: m[widgetId].map((x, i) => (i === index ? { ...x, enabled } : x)) });
    log(12, `${enabled ? "enable" : "disable"} transform ${index + 1} (enabled_transforms)`, "tool_5 select", "done");
    log(12, "run enabled transforms (transformed_data)", "tool_4 execute", "done");
    log(12, "render chart (transformed_chart)", "tool_4 translate", "done");
  }

  function exportSpec() {
    if (!shownSpec) return;
    const blob = new Blob([JSON.stringify(renderableSpec(shownSpec, transformedRows), null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${dataset?.name ?? "chart"}.vl.json`;
    a.click();
  }

  // ---------------------------------------------------------------- view

  return (
    <div className="app">
      <header>
        <h1>System X</h1>
        <span className="muted">Describe a chart, refine it, and add widgets — in words.</span>
        {busy && <span className="busy"><span className="spinner" /> {busy}</span>}
      </header>

      <aside className="left panel">
        <h2>Data</h2>
        <div className="buttons">
          <label className="button">
            Load data (CSV/JSON)
            <input type="file" accept=".csv,.tsv,.json" hidden onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0], "data")} />
          </label>
          <label className="button secondary">
            Import chart spec
            <input type="file" accept=".json" hidden onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0], "spec")} />
          </label>
        </div>
        <div className="samples">
          <span className="muted small">Samples:</span>
          {SAMPLES.map((s) => (
            <button key={s.url} className="link" onClick={() => loadSample(s)} disabled={!!busy}>{s.label}</button>
          ))}
        </div>
        {dataset && <h3>{dataset.name}</h3>}
        {summary && <SummaryPanel summary={summary} enriching={enriching} onPick={(p) => setChartPrompt(p)} />}
      </aside>

      <main className="center">
        <form className="prompt-bar" onSubmit={onCreateChart}>
          <input
            value={chartPrompt}
            onChange={(e) => setChartPrompt(e.target.value)}
            placeholder={dataset ? "Describe the chart you want, e.g. “monthly revenue by store as lines”" : "Load a dataset first"}
            disabled={!dataset || !!busy}
          />
          <button type="submit" disabled={!summary || !chartPrompt.trim() || !!busy}>Create chart</button>
          {baseSpec && chartPrompt && (
            <button type="button" className="secondary" disabled={!!busy} onClick={() => onCreateChart()} title="Generate a new chart for the same prompt">↻</button>
          )}
        </form>

        {error && <div className="error">{error}</div>}
        {notice && <div className="notice">{notice}</div>}
        {transformError && <div className="error">Transform error: {transformError}</div>}

        <section className="panel chart-panel">
          <div className="chart-head">
            <span className="muted small">
              {history.length ? history[history.length - 1].label : ""}
              {renderSpec ? " · modified by widgets" : ""}
              {ordered.some((o) => o.item.enabled) ? ` · ${transformedRows.length}/${dataset?.rows.length} rows after transforms` : ""}
            </span>
            {shownSpec && <button className="link" onClick={exportSpec}>Export spec</button>}
          </div>
          <ChartView spec={shownSpec} rows={transformedRows} />
        </section>

        <form className="refine panel" onSubmit={onRefine}>
          <div className="segmented">
            <button type="button" className={refineMode === "edit" ? "on" : ""} onClick={() => setRefineMode("edit")}>Edit chart</button>
            <button type="button" className={refineMode === "widget" ? "on" : ""} onClick={() => setRefineMode("widget")}>Add widget</button>
          </div>
          <input
            value={refinePrompt}
            onChange={(e) => setRefinePrompt(e.target.value)}
            placeholder={
              refineMode === "edit"
                ? "e.g. “color bars by region and let me pick the color scheme”"
                : "e.g. “a slider to show only rows with revenue above a threshold”"
            }
            disabled={!baseSpec || !!busy}
          />
          <button type="submit" disabled={!baseSpec || !refinePrompt.trim() || !!busy}>{refineMode === "edit" ? "Apply edit" : "Build widget"}</button>
        </form>

        <section className="panel tabs">
          <nav>
            {(["data", "transformed", "spec", "trace"] as Tab[]).map((t) => (
              <button key={t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>
                {t === "data" ? "Dataset" : t === "transformed" ? "Transformed data" : t === "spec" ? "Spec versions" : "Process trace"}
              </button>
            ))}
          </nav>
          {tab === "data" && dataset && <DataTable columns={dataset.columns} rows={dataset.rows} />}
          {tab === "transformed" && dataset && <DataTable columns={transformedColumns} rows={transformedRows} />}
          {tab === "spec" && (
            <div className="specs">
              {renderSpec && (
                <details open>
                  <summary>current spec after widget callbacks</summary>
                  <pre>{JSON.stringify(renderSpec, null, 2)}</pre>
                </details>
              )}
              {history.slice().reverse().map((h) => (
                <details key={h.label} open={h === history[history.length - 1] && !renderSpec}>
                  <summary>{h.label}{h.note ? ` — ${h.note}` : ""}</summary>
                  {h.validation && h.validation.warnings.length > 0 && <div className="small muted">warnings: {h.validation.warnings.join("; ")}</div>}
                  <pre>{JSON.stringify(h.spec, null, 2)}</pre>
                </details>
              ))}
              {lastAttempts.length > 1 && (
                <details>
                  <summary>generation attempts for the last chart prompt ({lastAttempts.length})</summary>
                  {lastAttempts.map((a) => (
                    <div key={a.label}>
                      <strong>{a.label}</strong> {a.validation.valid ? "✓ valid" : `✗ ${a.validation.errors.join("; ")}`}
                      <pre>{JSON.stringify(a.spec, null, 2)}</pre>
                    </div>
                  ))}
                </details>
              )}
            </div>
          )}
          {tab === "trace" && <TracePanel trace={trace} />}
        </section>
      </main>

      <aside className="right panel">
        <h2>Widgets</h2>
        {widgets.length === 0 && <p className="muted small">Widgets built from an edit or a widget request appear here. Interact with them to update the chart.</p>}
        {widgets.map((w) => (
          <WidgetView key={w.id} widget={w} onEvent={onWidgetEvent} onRemove={() => onRemoveWidget(w.id)} />
        ))}
        <h2>Data transforms</h2>
        <TransformsPanel ordered={ordered} widgets={widgets} onToggle={onToggleTransform} />
      </aside>
    </div>
  );
}

function collectAs(m: WidgetTransformMapping): string[] {
  const out: string[] = [];
  for (const items of Object.values(m))
    for (const { transform: t } of items) {
      if ("as" in t && t.as) out.push(t.as);
      if (t.type === "aggregate" && !t.as) out.push(t.op === "count" ? "count" : `${t.op}_${t.field}`);
    }
  return out;
}
