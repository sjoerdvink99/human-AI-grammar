import { useCallback, useEffect, useRef, useState } from 'react'
import { api, type SpecReply } from './api'
import { ChartView } from './components/ChartView'
import { DataPanel } from './components/DataPanel'
import { WidgetPanel } from './components/WidgetPanel'
import { decomposeImportedSpec, evaluateSpec, extractChartContext, extractChartError, preprocessSpec } from './tools/specTools'
import { applyTransforms, orderedEnabledTransforms, setEnabled, updateMapping } from './tools/transformTools'
import { analyzeWidget, callbackContext, executeCallback } from './tools/widgetTools'
import type { DataSummary, Dataset, InstalledWidget, Row, StepLog, Validation, VLSpec, WidgetEvent, WidgetTransformMapping } from './types'

type Mode = 'create' | 'edit' | 'widget'

/** The rendered view: chart_spec + widget_transform_mapping + transformed_data, committed together. */
interface ViewState { spec: VLSpec; mapping: WidgetTransformMapping; rows: Row[] }

let stepId = 0

export default function App() {
  const [dataset, setDataset] = useState<Dataset | null>(null) // dataset_1
  const [summary, setSummary] = useState<DataSummary | null>(null) // data_summary_1 / data_summary_2
  const [enriched, setEnriched] = useState(false)
  const [view, setView] = useState<ViewState | null>(null)
  const [widgets, setWidgets] = useState<InstalledWidget[]>([])
  const [widgetErrors, setWidgetErrors] = useState<Record<string, string>>({})
  const [mode, setMode] = useState<Mode>('create')
  const [prompt, setPrompt] = useState('')
  const [busy, setBusy] = useState(false)
  const [steps, setSteps] = useState<StepLog[]>([])
  const [error, setError] = useState<string | null>(null)
  const [lastValidation, setLastValidation] = useState<Validation | null>(null)
  const [importText, setImportText] = useState('')
  const [showImport, setShowImport] = useState(false)

  // Latest state for async flows and widget callbacks.
  const live = useRef({ dataset, summary, view, widgets })
  live.current = { dataset, summary, view, widgets }

  // ---------- step log (loading states for generative steps) ----------
  const step = useCallback(async <T,>(label: string, fn: () => Promise<T> | T): Promise<T> => {
    const id = ++stepId
    setSteps((s) => [...s, { id, label, status: 'running' }])
    try {
      const r = await fn()
      setSteps((s) => s.map((x) => (x.id === id ? { ...x, status: 'done' } : x)))
      return r
    } catch (e) {
      setSteps((s) => s.map((x) => (x.id === id ? { ...x, status: 'failed', detail: (e as Error).message } : x)))
      throw e
    }
  }, [])

  const run = useCallback(async (fn: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    setSteps([])
    try {
      await fn()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }, [])

  // ---------- tool_4 execute + translate: commit a view ----------
  const viewSeq = useRef(0)
  const commitView = useCallback(async (spec: VLSpec, mapping: WidgetTransformMapping) => {
    const seq = ++viewSeq.current
    const base = live.current.dataset?.rows ?? []
    const rows = await applyTransforms(base, orderedEnabledTransforms(mapping)) // [tool_4 execute]
    if (seq === viewSeq.current) setView({ spec, mapping, rows }) // → [tool_4 translate] in <ChartView>
  }, [])

  // ---------- process 1: summarize dataset ----------
  const summarize = useCallback(async (ds: Dataset) => {
    const s1 = await step('tool_1 extract · field types, statistics, samples', () => api.extractSummary(ds.rows, ds.name))
    setSummary(s1)
    setEnriched(false)
    const s2 = await step('model expand~ · dataset & field descriptions, semantic types', () => api.expandSummary(s1))
    setSummary(s2)
    setEnriched(true)
    return s2
  }, [step])

  const resetSession = (ds: Dataset) => {
    live.current.dataset = ds
    setDataset(ds)
    setSummary(null)
    setEnriched(false)
    setView(null)
    setWidgets([])
    setWidgetErrors({})
    setLastValidation(null)
    setMode('create')
  }

  const importDataset = (load: () => Promise<{ name: string; rows: Row[] }>) =>
    run(async () => {
      const ds = await step('load dataset', load)
      if (!ds.rows.length) throw new Error('Dataset is empty.')
      resetSession(ds)
      await summarize(ds)
    })

  // ---------- process 3: import existing visualization ----------
  const importSpec = () =>
    run(async () => {
      let parsed: unknown
      try {
        parsed = JSON.parse(importText)
      } catch (e) {
        throw new Error(`Imported specification is not valid JSON: ${(e as Error).message}`)
      }
      const { rows, spec } = await step('tool_5 decompose · separate dataset and chart spec', () => decomposeImportedSpec(parsed))
      const ds = { name: 'imported', rows }
      resetSession(ds)
      setShowImport(false)
      await summarize(ds)
      await step('tool_4 translate · render chart', () => commitView(spec, {}))
      setMode('edit')
    })

  // ---------- tool_2 evaluate with processes 6 (repair) and 7 (retry) ----------
  const evaluateWithRepair = useCallback(async (first: SpecReply, regenerate: () => Promise<SpecReply>, rows: Row[]): Promise<VLSpec> => {
    const v1 = await step('tool_2 evaluate · parse & compile spec', () => evaluateSpec(first.spec_text, rows))
    setLastValidation(v1)
    if (v1.ok) return v1.spec!
    const err = await step('tool_2 extract · chart error', () => extractChartError(v1))
    if (first.session_id) {
      const repaired = await step(`model modify~ · repair spec (${v1.stage} error)`, () => api.repairChart(first.session_id!, err))
      const v2 = await step('tool_2 evaluate · repaired spec', () => evaluateSpec(repaired.spec_text, rows))
      setLastValidation(v2)
      if (v2.ok) return v2.spec!
    }
    const retried = await step('model generate~ · retry original prompt', regenerate)
    const v3 = await step('tool_2 evaluate · retried spec', () => evaluateSpec(retried.spec_text, rows))
    setLastValidation(v3)
    if (v3.ok) return v3.spec!
    throw new Error(`Could not produce a valid specification: ${v3.error}`)
  }, [step])

  // ---------- process 2: generate initial visualization ----------
  const createChart = (chartPrompt: string) =>
    run(async () => {
      const { summary: s2, dataset: ds } = live.current
      if (!ds || !s2) throw new Error('Import a dataset first.')
      const gen = () => api.generateChart(s2, chartPrompt)
      const first = await step('model generate~ · chart spec from prompt', gen)
      const spec = await evaluateWithRepair(first, gen, ds.rows)
      setWidgets([])
      setWidgetErrors({})
      await step('tool_4 translate · render chart', () => commitView(spec, {}))
      setMode('edit')
      setPrompt('')
    })

  // ---------- shared by processes 4 and 5: tool_3 modify + tool_5 compose ----------
  const synthesizeAndInstall = useCallback(async (mode: 'edit' | 'request', userPrompt: string, spec: VLSpec, mapping: WidgetTransformMapping) => {
    const { summary: s2, widgets: ws } = live.current
    const context = extractChartContext(spec)
    const raw = await step(`model generate~ · widget HTML + callback`, () => api.generateWidget(mode, s2!, spec, context, userPrompt))
    const order = ws.reduce((m, w) => Math.max(m, w.order), 0) + 1
    const id = `w${order}`
    const analyzed = await step('tool_3 modify · sanitize HTML, analyse callback', async () => {
      const a = analyzeWidget(raw, id)
      // program check: dry-run the callback with the widget's initial values
      const res = await executeCallback(a.callback, spec, raw.initial_inputs, callbackContext(s2))
      return { a, res }
    })
    const widget: InstalledWidget = { id, order, origin: mode, prompt: userPrompt, title: raw.title, kind: raw.kind, html: analyzed.a.html, callback: analyzed.a.callback, keys: analyzed.a.keys, warnings: analyzed.a.warnings }
    let nextSpec = spec
    let nextMapping = mapping
    await step('tool_5 compose · install widget', async () => {
      // A widget created from an edit is initialized to that edit: if it owns data transforms, register them now.
      if (mode === 'edit' && analyzed.res.transforms?.length) {
        const v = await evaluateSpec(analyzed.res.spec, live.current.dataset!.rows)
        if (v.ok) {
          nextSpec = v.spec!
          nextMapping = updateMapping(mapping, id, analyzed.res.transforms, order)
        } else widget.warnings.push(`initial transform not applied: ${v.error}`)
      }
      setWidgets((w) => [...w, widget])
    })
    return { spec: nextSpec, mapping: nextMapping }
  }, [step])

  // ---------- process 4: edit visualization and synthesize widget ----------
  const editChart = (editPrompt: string) =>
    run(async () => {
      const { summary: s2, dataset: ds, view: v } = live.current
      if (!ds || !s2 || !v) throw new Error('Create a chart first.')
      const spec1 = v.spec
      const context = await step('tool_2 extract · chart context', () => extractChartContext(spec1))
      const mod = () => api.modifyChart(s2, spec1, context, editPrompt)
      const first = await step('model modify~ · update chart spec', mod)
      const spec2 = await evaluateWithRepair(first, mod, v.rows)
      let final = { spec: spec2, mapping: v.mapping }
      try {
        final = await synthesizeAndInstall('edit', editPrompt, spec2, v.mapping)
      } catch (e) {
        setError(`Chart updated, but the widget could not be created: ${(e as Error).message}`)
      }
      await step('tool_4 translate · render chart', () => commitView(final.spec, final.mapping))
      setPrompt('')
    })

  // ---------- process 5: request a dynamic widget ----------
  const requestWidget = (widgetPrompt: string) =>
    run(async () => {
      const { summary: s2, view: v } = live.current
      if (!s2 || !v) throw new Error('Create a chart first.')
      await step('tool_2 extract · chart context', () => extractChartContext(v.spec))
      await synthesizeAndInstall('request', widgetPrompt, v.spec, v.mapping)
      setPrompt('')
    })

  // ---------- processes 8–11: widget interaction (no model calls) ----------
  const running = useRef(false)
  const pendingEvents = useRef<WidgetEvent[]>([])
  const processWidgetEvent = useCallback(async (ev: WidgetEvent) => {
    const { view: v, widgets: ws, summary: s2 } = live.current
    const w = ws.find((x) => x.id === ev.widgetId)
    if (!v || !w) return
    try {
      const res = await executeCallback(w.callback, v.spec, ev.inputs, callbackContext(s2)) // [tool_5 execute]
      const spec = preprocessSpec(res.spec)
      let mapping = v.mapping
      if (res.transforms) mapping = updateMapping(mapping, w.id, res.transforms, w.order) // [tool_5 compose]/[tool_5 modify]
      await commitView(spec, mapping) // ordered transforms → [tool_4 execute] → [tool_4 translate]
      setWidgetErrors((e) => ({ ...e, [w.id]: '' }))
    } catch (e) {
      setWidgetErrors((er) => ({ ...er, [w.id]: (e as Error).message }))
    }
  }, [commitView])

  const onWidgetEvent = useCallback(async (ev: WidgetEvent) => {
    // keep only the latest pending event per widget; process sequentially so each callback sees the current spec
    pendingEvents.current = [...pendingEvents.current.filter((p) => p.widgetId !== ev.widgetId), ev]
    if (running.current) return
    running.current = true
    while (pendingEvents.current.length) {
      const next = pendingEvents.current.shift()!
      await processWidgetEvent(next)
    }
    running.current = false
  }, [processWidgetEvent])

  // ---------- process 12: enable / disable data transformation ----------
  const onToggle = useCallback((widgetId: string, enabled: boolean) => {
    const v = live.current.view
    if (!v) return
    commitView(v.spec, setEnabled(v.mapping, widgetId, enabled)).catch((e) => setError(String(e)))
  }, [commitView])

  // ---------- prompt bar ----------
  const submit = () => {
    const p = prompt.trim()
    if (!p || busy) return
    if (mode === 'create') createChart(p)
    else if (mode === 'edit') editChart(p)
    else requestWidget(p)
  }

  useEffect(() => {
    if (!view && mode !== 'create') setMode('create')
  }, [view, mode])

  const placeholder = {
    create: 'Describe the chart you want, e.g. "line chart of price over time per symbol"',
    edit: 'Describe an edit, e.g. "make the lines thicker" or "only show AAPL and MSFT"',
    widget: 'Describe a widget, e.g. "a slider to change the chart height" or "a dropdown to pick the y field"',
  }[mode]

  const hasTransforms = view && Object.values(view.mapping).some((m) => m.enabled && m.transforms.length)

  return (
    <div className="app">
      <header>
        <h1>System X</h1>
        <span className="muted">natural-language chart editing with synthesized widgets</span>
      </header>
      <div className="columns">
        <aside className="left">
          <h2>Data</h2>
          <div className="btn-row">
            <label className="btn">
              Upload CSV/JSON
              <input type="file" accept=".csv,.json" hidden disabled={busy}
                onChange={(e) => { const f = e.target.files?.[0]; if (f) importDataset(() => api.parseFile(f)); e.target.value = '' }} />
            </label>
            <button disabled={busy} onClick={() => importDataset(() => api.sample('stocks'))}>Sample: stocks</button>
            <button disabled={busy} onClick={() => importDataset(() => api.sample('weather'))}>Sample: weather</button>
          </div>
          <button className="link" onClick={() => setShowImport((s) => !s)}>Import a Vega-Lite spec with inline data…</button>
          {showImport && (
            <div className="import-box">
              <textarea rows={8} value={importText} onChange={(e) => setImportText(e.target.value)} placeholder='{"data": {"values": [...]}, "mark": "bar", "encoding": {...}}' />
              <div className="btn-row">
                <label className="btn small">
                  Load file
                  <input type="file" accept=".json,.vl.json" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) setImportText(await f.text()); e.target.value = '' }} />
                </label>
                <button disabled={busy || !importText.trim()} onClick={importSpec}>Import</button>
              </div>
            </div>
          )}
          {dataset ? <DataPanel dataset={dataset} summary={summary} enriched={enriched} /> : <p className="muted small">Import a dataset to begin.</p>}
          {dataset && summary && !enriched && !busy && (
            <button onClick={() => run(async () => { await summarize(dataset) })}>Retry summary enrichment</button>
          )}
        </aside>

        <main>
          <div className="chart-area">
            {view ? (
              <>
                <ChartView spec={view.spec} rows={view.rows} />
                {hasTransforms && <div className="muted small">Showing {view.rows.length} of {dataset?.rows.length} rows after widget transforms.</div>}
              </>
            ) : (
              <div className="placeholder">{enriched ? 'Describe a chart below to create it.' : dataset ? 'Summarizing data…' : 'No chart yet.'}</div>
            )}
          </div>

          <div className="prompt-bar">
            <div className="mode-toggle" role="tablist">
              <button className={mode === 'create' ? 'active' : ''} onClick={() => setMode('create')} disabled={!enriched}>New chart</button>
              <button className={mode === 'edit' ? 'active' : ''} onClick={() => setMode('edit')} disabled={!view}>Edit chart</button>
              <button className={mode === 'widget' ? 'active' : ''} onClick={() => setMode('widget')} disabled={!view}>Request widget</button>
            </div>
            <div className="prompt-row">
              <textarea rows={2} value={prompt} placeholder={placeholder} disabled={!enriched || busy}
                onChange={(e) => setPrompt(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit() } }} />
              <button className="primary" disabled={!enriched || busy || !prompt.trim()} onClick={submit}>{busy ? 'Working…' : 'Send'}</button>
            </div>
          </div>

          {error && <div className="error">{error}</div>}
          {steps.length > 0 && (
            <ol className="steps">
              {steps.map((s) => (
                <li key={s.id} className={s.status}>
                  <span className="dot" />{s.label}{s.detail && <div className="small">{s.detail}</div>}
                </li>
              ))}
            </ol>
          )}
          {view && (
            <details className="spec-details">
              <summary className="small">Current chart specification{lastValidation && !lastValidation.ok ? ' (last validation failed)' : ''}</summary>
              <pre>{JSON.stringify(view.spec, null, 2)}</pre>
              {lastValidation?.error && <div className="muted small">tool_2: {lastValidation.error}</div>}
            </details>
          )}
        </main>

        <aside className="right">
          <h2>Widgets</h2>
          <WidgetPanel widgets={widgets} mapping={view?.mapping ?? {}} errors={widgetErrors} onEvent={onWidgetEvent} onToggle={onToggle} />
        </aside>
      </div>
    </div>
  )
}
