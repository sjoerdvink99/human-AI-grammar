import { useEffect, useState } from 'react'
import { api, type CausalSettings, type Dataset } from '../api'

type Props = {
  dataset: Dataset | null
  onDataset: (d: Dataset) => void
  onGenerate: (s: CausalSettings) => void
  busy: boolean
  canDownload: boolean
  rowsChanged: number | null
  onError: (e: string) => void
}

/** Process 1 (human specify -> causal_settings_1) and process 7 (download_choice_1). */
export default function GeneratorPanel({ dataset, onDataset, onGenerate, busy, canDownload, rowsChanged, onError }: Props) {
  const [samples, setSamples] = useState<{ name: string; description: string }[]>([])
  const [label, setLabel] = useState('')
  const [nominal, setNominal] = useState<string[]>([])
  const [pValue, setPValue] = useState(0.05)

  useEffect(() => {
    api.datasets().then(setSamples).catch((e) => onError(String(e.message ?? e)))
  }, [onError])

  useEffect(() => {
    if (!dataset) return
    const cols = dataset.columns
    setNominal(cols.filter((c) => c.suggested_nominal).map((c) => c.name))
    const last = cols[cols.length - 1]
    const binary = [...cols].reverse().find((c) => c.n_unique === 2)
    setLabel((binary ?? last).name)
  }, [dataset])

  const pick = async (name: string) => {
    try {
      onDataset(await api.loadSample(name))
    } catch (e) {
      onError((e as Error).message)
    }
  }

  return (
    <div className="panel">
      <h2>Generator</h2>
      <section>
        <h3>1 · Dataset</h3>
        <select value={dataset && samples.some((s) => s.name === dataset.name) ? dataset.name : ''} onChange={(e) => e.target.value && pick(e.target.value)}>
          <option value="">— choose a sample dataset —</option>
          {samples.map((s) => (
            <option key={s.name} value={s.name} title={s.description}>
              {s.name}
            </option>
          ))}
        </select>
        <label className="upload">
          or upload CSV
          <input
            type="file"
            accept=".csv,text/csv"
            onChange={async (e) => {
              const f = e.target.files?.[0]
              if (!f) return
              try {
                onDataset(await api.upload(f))
              } catch (err) {
                onError((err as Error).message)
              }
              e.target.value = ''
            }}
          />
        </label>
        {dataset && (
          <p className="muted small">
            <b>{dataset.name}</b> · {dataset.n_rows} rows · {dataset.columns.length} attributes
          </p>
        )}
      </section>

      {dataset && (
        <section>
          <h3>2 · Causal settings</h3>
          <label className="field">
            Classification label
            <select value={label} onChange={(e) => setLabel(e.target.value)}>
              {dataset.columns.map((c) => (
                <option key={c.name}>{c.name}</option>
              ))}
            </select>
          </label>
          <div className="field">
            Nominal attributes
            <div className="checks">
              {dataset.columns.map((c) => (
                <label key={c.name} className={c.name === label ? 'disabled' : ''} title={c.name === label ? 'the label is always nominal' : `${c.n_unique} distinct values`}>
                  <input
                    type="checkbox"
                    checked={c.name === label || nominal.includes(c.name)}
                    disabled={c.name === label}
                    onChange={(e) => setNominal((n) => (e.target.checked ? [...n, c.name] : n.filter((x) => x !== c.name)))}
                  />
                  {c.name}
                  {c.dtype === 'text' && <span className="muted"> (text)</span>}
                </label>
              ))}
            </div>
          </div>
          <label className="field">
            Independence-test p-value
            <select value={pValue} onChange={(e) => setPValue(Number(e.target.value))}>
              {[0.001, 0.01, 0.05, 0.1].map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </label>
          <button className="primary" disabled={busy || !label} onClick={() => onGenerate({ label, nominal: Array.from(new Set([...nominal, label])), p_value: pValue })}>
            {busy ? 'Discovering…' : 'Generate causal model'}
          </button>
        </section>
      )}

      <section>
        <h3>Export</h3>
        {canDownload ? (
          <a className="button primary" href={dataset ? api.exportUrl(dataset.session_id) : '#'} download>
            ⬇ Debiased Data
          </a>
        ) : (
          <button disabled title="Make a debiasing edit first">
            ⬇ Debiased Data
          </button>
        )}
        {rowsChanged !== null && <p className="muted small">{rowsChanged} rows differ from the original.</p>}
      </section>
    </div>
  )
}
