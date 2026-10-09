import { useCallback, useEffect, useState } from 'react'
import {
  api,
  type CausalModel,
  type CausalPath,
  type CausalSettings,
  type Dataset,
  type DistributionView as DV,
  type EdgeEdit,
  type EvaluationSettings,
  type Focus,
  type Metrics,
  type ModelPayload,
  type Round,
} from './api'
import CausalNetwork from './components/CausalNetwork'
import Dashboard from './components/Dashboard'
import DistributionView from './components/DistributionView'
import EdgeEditor from './components/EdgeEditor'
import EvaluationPanel from './components/EvaluationPanel'
import GeneratorPanel from './components/GeneratorPanel'
import PathFinder from './components/PathFinder'

type Mode = 'refine' | 'debias'

export default function App() {
  // ---- representations (named after design.json) ----
  const [dataset, setDataset] = useState<Dataset | null>(null) // dataset_1
  const [causalSettings, setCausalSettings] = useState<CausalSettings | null>(null) // causal_settings_1
  const [causalModel, setCausalModel] = useState<ModelPayload | null>(null) // causal_model_n (+ BIC history)
  const [bicChange, setBicChange] = useState<{ value: number; edit: EdgeEdit } | null>(null) // bic_change_1
  const [refinedModel, setRefinedModel] = useState<CausalModel | null>(null) // refined_causal_model_1
  const [debiasedModel, setDebiasedModel] = useState<CausalModel | null>(null) // debiased_causal_model_n
  const [debiasInfo, setDebiasInfo] = useState<{ affected: string[]; rows_changed: number; version: number } | null>(null) // debiased_dataset_1 summary
  const [focus, setFocus] = useState<Focus | null>(null) // focus_1
  const [distribution, setDistribution] = useState<DV | null>(null) // distribution_view_1
  const [paths, setPaths] = useState<CausalPath[] | null>(null) // causal_paths_1*
  const [highlight, setHighlight] = useState<number | null>(null)
  const [originalMetrics, setOriginalMetrics] = useState<Metrics | null>(null) // original_metrics_1
  const [debiasedMetrics, setDebiasedMetrics] = useState<Metrics | null>(null) // debiased_metrics_1
  const [metricsStale, setMetricsStale] = useState(false)
  const [rounds, setRounds] = useState<Round[]>([])

  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [distLoading, setDistLoading] = useState(false)

  const mode: Mode = refinedModel ? 'debias' : 'refine'
  const sid = dataset?.session_id ?? ''
  const shownModel = mode === 'debias' ? debiasedModel : causalModel?.model

  const run = useCallback(async <T,>(what: string, f: () => Promise<T>): Promise<T | undefined> => {
    setBusy(what)
    setError(null)
    try {
      return await f()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }, [])
  const onError = useCallback((e: string) => setError(e), [])

  // ---- process 1 ----
  const onDataset = (d: Dataset) => {
    setDataset(d)
    setCausalSettings(null)
    setCausalModel(null)
    setRefinedModel(null)
    setDebiasedModel(null)
    setDebiasInfo(null)
    setFocus(null)
    setDistribution(null)
    setPaths(null)
    setOriginalMetrics(null)
    setDebiasedMetrics(null)
    setRounds([])
    setBicChange(null)
  }
  const onGenerate = (s: CausalSettings) =>
    run('generate', async () => {
      const r = await api.generate(sid, s)
      setCausalSettings(s)
      setCausalModel(r)
      setRefinedModel(null)
      setDebiasedModel(null)
      setDebiasInfo(null)
      setBicChange(null)
      setFocus(null)
      setPaths(null)
      setOriginalMetrics(null)
      setDebiasedMetrics(null)
      setRounds([])
    })

  // ---- process 2 (refine) and process 6 (debias) edits ----
  const onEdit = (e: EdgeEdit) =>
    run('edit', async () => {
      if (mode === 'refine') {
        const r = await api.refineEdit(sid, e)
        setCausalModel(r)
        setBicChange({ value: r.bic_change ?? 0, edit: e })
      } else {
        const r = await api.debiasEdit(sid, e) // human modify + tool_5 execute
        setDebiasedModel(r.debiased_causal_model)
        setDebiasInfo(r)
        setMetricsStale(true)
      }
      if (e.op === 'delete') setFocus(null)
      if (e.op === 'reverse' || e.op === 'orient') setFocus({ kind: 'edge', source: e.op === 'reverse' ? e.target : e.source, target: e.op === 'reverse' ? e.source : e.target })
      setPaths(null)
    })
  const onUndo = () =>
    run('undo', async () => {
      if (mode === 'refine') {
        setCausalModel(await api.refineUndo(sid))
      } else {
        const r = await api.debiasUndo(sid)
        setDebiasedModel(r.debiased_causal_model)
        setDebiasInfo(r.version === 0 ? null : r)
        setMetricsStale(true)
      }
      setBicChange(null)
      setPaths(null)
    })
  const onAccept = () =>
    run('accept', async () => {
      const r = await api.accept(sid)
      setRefinedModel(r.refined_causal_model)
      setDebiasedModel(r.refined_causal_model)
      setDebiasInfo(null)
      setBicChange(null)
      setDebiasedMetrics(null)
      setRounds([])
    })
  const onReopen = () => {
    if (!confirm('Return to refining? Debiasing edits will be discarded.')) return
    run('reopen', async () => {
      setCausalModel(await api.reopen(sid))
      setRefinedModel(null)
      setDebiasedModel(null)
      setDebiasInfo(null)
      setDebiasedMetrics(null)
      setRounds([])
    })
  }

  // ---- process 3: focus -> distribution view (refreshes when the debiased data changes) ----
  useEffect(() => {
    if (!focus || !sid || !causalModel) {
      setDistribution(null)
      return
    }
    let live = true
    setDistLoading(true)
    api
      .distribution(sid, focus)
      .then((d) => live && setDistribution(d))
      .catch((e) => live && setError(e.message))
      .finally(() => live && setDistLoading(false))
    return () => {
      live = false
    }
  }, [focus, sid, causalModel, debiasInfo])

  // ---- process 4 ----
  const onFindPaths = (source: string, outcome: string) =>
    run('paths', async () => {
      const r = await api.paths(sid, { source, outcome })
      setPaths(r.paths)
      setHighlight(r.paths.length ? 0 : null)
    })

  // ---- process 5 ----
  const onEvaluate = (es: EvaluationSettings) =>
    run('evaluate', async () => {
      const r = await api.evaluate(sid, es)
      setOriginalMetrics(r.original_metrics)
      setDebiasedMetrics(null)
      setRounds([])
    })

  // ---- process 6: evaluate_choice -> debiased_metrics -> comparison dashboard ----
  const onEvaluateDebiased = () =>
    run('evaluate-debiased', async () => {
      const r = await api.debiasEvaluate(sid)
      setDebiasedMetrics(r.debiased_metrics)
      setRounds(r.rounds)
      setMetricsStale(false)
    })

  const canUndo = mode === 'refine' ? (causalModel?.version ?? 1) > 1 : (debiasInfo?.version ?? 0) > 0

  return (
    <div className="app">
      <header>
        <h1>System X</h1>
        <span className="subtitle">causal-network bias auditing &amp; debiasing</span>
        {causalModel && (
          <nav className="stepper">
            <span className={mode === 'refine' ? 'on' : 'done'}>① Refine causal model</span>
            <span className={mode === 'debias' ? 'on' : ''}>② Debias</span>
          </nav>
        )}
        {busy && <span className="busy">working: {busy}…</span>}
      </header>
      {error && (
        <div className="error" onClick={() => setError(null)}>
          {error} <span className="muted">(click to dismiss)</span>
        </div>
      )}

      <main>
        <aside className="left">
          <GeneratorPanel dataset={dataset} onDataset={onDataset} onGenerate={onGenerate} busy={busy === 'generate'} canDownload={!!debiasInfo} rowsChanged={debiasInfo?.rows_changed ?? null} onError={onError} />
          {dataset && !causalModel && (
            <div className="panel">
              <h3>Preview</h3>
              <div className="preview">
                <table>
                  <thead>
                    <tr>
                      {dataset.columns.map((c) => (
                        <th key={c.name}>{c.name}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {dataset.preview.map((r, i) => (
                      <tr key={i}>
                        {dataset.columns.map((c) => (
                          <td key={c.name}>{r[c.name]}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </aside>

        <section className="center panel">
          <div className="panel-head">
            <h2>Causal network {mode === 'debias' && <span className="badge debias">Debias mode</span>}</h2>
            <div className="legend small">
              <span><i style={{ background: '#2b6cb0' }} /> positive</span>
              <span><i style={{ background: '#dd6b20' }} /> negative</span>
              <span><i className="dashed" /> undirected</span>
              {mode === 'debias' && <span><i className="deleted" /> deleted</span>}
              <span>width = |strength|</span>
            </div>
          </div>
          {!shownModel ? (
            <div className="empty">Choose a dataset, set the causal settings and generate a causal model.</div>
          ) : (
            <>
              <CausalNetwork
                model={shownModel}
                reference={mode === 'debias' ? refinedModel : null}
                label={causalSettings?.label}
                focus={focus}
                onFocus={setFocus}
                highlight={paths && highlight !== null ? paths[highlight]?.nodes : null}
                affected={mode === 'debias' ? debiasInfo?.affected : undefined}
              />
              <div className="editor">
                <EdgeEditor mode={mode} model={shownModel} focus={focus} busy={!!busy} onEdit={onEdit} />
              </div>

              {mode === 'refine' && causalModel && (
                <div className="refinebar">
                  {bicChange ? (
                    <div className={`bic ${bicChange.value < 0 ? 'good' : 'bad'}`}>
                      {bicChange.edit.op} {bicChange.edit.source}→{bicChange.edit.target}: ΔBIC <b>{bicChange.value > 0 ? '+' : ''}{bicChange.value.toFixed(1)}</b>{' '}
                      {bicChange.value < 0 ? '(model fits better)' : '(model fits worse)'}
                      <button onClick={() => setBicChange(null)}>Keep</button>
                      <button onClick={onUndo} disabled={!!busy}>Undo</button>
                    </div>
                  ) : (
                    <div className="small muted">
                      Model version {causalModel.version} · BIC {causalModel.bic.toFixed(1)}
                      {canUndo && (
                        <button className="link" onClick={onUndo} disabled={!!busy}>
                          undo last edit
                        </button>
                      )}
                    </div>
                  )}
                  <div className="row">
                    {causalModel.undirected > 0 && <span className="warn small">{causalModel.undirected} undirected edge(s) — orient them before debiasing</span>}
                    <button className="primary" disabled={!!busy || causalModel.undirected > 0} onClick={onAccept}>
                      Model is reliable → Debias
                    </button>
                  </div>
                </div>
              )}

              {mode === 'debias' && (
                <div className="refinebar">
                  <div className="small">
                    {debiasInfo ? (
                      <>
                        Simulated debiased data: regenerated <b>{debiasInfo.affected.join(', ') || 'nothing'}</b> · {debiasInfo.rows_changed} rows changed{' '}
                      </>
                    ) : (
                      <span className="muted">Delete, weaken, strengthen or add edges to simulate a debiased dataset.</span>
                    )}
                    {canUndo && (
                      <button className="link" onClick={onUndo} disabled={!!busy}>
                        undo last edit
                      </button>
                    )}
                  </div>
                  <div className="row">
                    <button className="link" onClick={onReopen}>
                      ← back to refining
                    </button>
                    <button className="primary" disabled={!!busy || !debiasInfo || !originalMetrics} title={!originalMetrics ? 'Run the fairness audit first' : ''} onClick={onEvaluateDebiased}>
                      Evaluate debiased data
                    </button>
                  </div>
                </div>
              )}

              <h3>Trace causal paths</h3>
              <PathFinder key={sid + (causalSettings?.label ?? '')} nodes={shownModel.nodes} defaultOutcome={causalSettings?.label} paths={paths} onFind={onFindPaths} highlighted={highlight} onHighlight={setHighlight} />
            </>
          )}
        </section>

        <aside className="right">
          <div className="panel">
            <h2>Comparison view</h2>
            <DistributionView view={distribution} loading={distLoading} />
          </div>
          {dataset && causalSettings && (
            <div className="panel">
              <h2>Fairness audit</h2>
              <EvaluationPanel key={sid + causalSettings.label} columns={dataset.columns} label={causalSettings.label} busy={busy === 'evaluate'} onEvaluate={onEvaluate} />
              {originalMetrics && (
                <>
                  {metricsStale && debiasedMetrics && <p className="warn small">The debiased data changed since the last evaluation — click “Evaluate debiased data”.</p>}
                  <Dashboard original={originalMetrics} debiased={debiasedMetrics} rounds={rounds} />
                </>
              )}
            </div>
          )}
        </aside>
      </main>
    </div>
  )
}
