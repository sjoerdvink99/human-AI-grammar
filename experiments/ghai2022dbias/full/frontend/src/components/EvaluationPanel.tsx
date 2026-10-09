import { useEffect, useState } from 'react'
import type { Column, Condition, EvaluationSettings } from '../api'

const CLASSIFIERS: [EvaluationSettings['classifier'], string][] = [
  ['logistic_regression', 'Logistic regression'],
  ['random_forest', 'Random forest'],
  ['decision_tree', 'Decision tree'],
  ['naive_bayes', 'Naive Bayes'],
]
const OPS: Condition['op'][] = ['==', '!=', '>=', '<', '>', '<=']

function Conditions({ title, conds, columns, onChange }: { title: string; conds: Condition[]; columns: Column[]; onChange: (c: Condition[]) => void }) {
  return (
    <div className="conds">
      <div className="small">{title}</div>
      {conds.map((c, i) => {
        const col = columns.find((x) => x.name === c.attr)
        const set = (patch: Partial<Condition>) => onChange(conds.map((x, j) => (j === i ? { ...x, ...patch } : x)))
        return (
          <div className="row" key={i}>
            <select value={c.attr} onChange={(e) => set({ attr: e.target.value, value: columns.find((x) => x.name === e.target.value)?.values?.[0] ?? '' })}>
              {columns.map((x) => (
                <option key={x.name}>{x.name}</option>
              ))}
            </select>
            <select value={c.op} onChange={(e) => set({ op: e.target.value as Condition['op'] })}>
              {OPS.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
            {col?.values && (c.op === '==' || c.op === '!=') ? (
              <select value={String(c.value)} onChange={(e) => set({ value: e.target.value })}>
                {col.values.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            ) : (
              <input value={String(c.value)} onChange={(e) => set({ value: e.target.value })} size={6} />
            )}
            <button className="icon" onClick={() => onChange(conds.filter((_, j) => j !== i))} title="remove condition">
              ×
            </button>
          </div>
        )
      })}
      <button className="link" onClick={() => onChange([...conds, { attr: columns[0].name, op: '==', value: columns[0].values?.[0] ?? '' }])}>
        + condition
      </button>
    </div>
  )
}

/** Process 5: human specify -> evaluation_settings_1. */
export default function EvaluationPanel({
  columns,
  label,
  busy,
  onEvaluate,
}: {
  columns: Column[]
  label: string
  busy: boolean
  onEvaluate: (s: EvaluationSettings) => void
}) {
  const features = columns.filter((c) => c.name !== label)
  const labelCol = columns.find((c) => c.name === label)
  const firstCat = features.find((c) => c.values && c.n_unique <= 10) ?? features[0]
  const [mode, setMode] = useState<EvaluationSettings['mode']>('attribute')
  const [sensitive, setSensitive] = useState(firstCat.name)
  const [privileged, setPrivileged] = useState<string[]>([])
  const [threshold, setThreshold] = useState<number>(0)
  const [groupA, setGroupA] = useState<Condition[]>([{ attr: firstCat.name, op: '==', value: firstCat.values?.[0] ?? '' }])
  const [groupB, setGroupB] = useState<Condition[]>([{ attr: firstCat.name, op: '==', value: firstCat.values?.[1] ?? '' }])
  const [classifier, setClassifier] = useState<EvaluationSettings['classifier']>('logistic_regression')
  const [favorable, setFavorable] = useState(labelCol?.values?.[labelCol.values.length - 1] ?? '')

  const sensCol = columns.find((c) => c.name === sensitive)
  const categorical = !!sensCol?.values && (sensCol.dtype === 'text' || sensCol.n_unique <= 10)

  useEffect(() => {
    if (!sensCol) return
    if (sensCol.values) setPrivileged([sensCol.values[sensCol.values.length - 1]])
    if (sensCol.min !== undefined && sensCol.max !== undefined) setThreshold(Number(((sensCol.min + sensCol.max) / 2).toPrecision(3)))
  }, [sensitive]) // eslint-disable-line react-hooks/exhaustive-deps

  const submit = () =>
    onEvaluate({
      mode,
      sensitive: mode === 'attribute' ? sensitive : undefined,
      privileged: mode === 'attribute' ? (categorical ? privileged : { op: '>=', value: threshold }) : undefined,
      group_a: mode === 'subgroups' ? groupA : [],
      group_b: mode === 'subgroups' ? groupB : [],
      classifier,
      favorable,
    })

  return (
    <div className="evalpanel">
      <div className="toggle">
        <button className={mode === 'attribute' ? 'on' : ''} onClick={() => setMode('attribute')}>
          Sensitive attribute
        </button>
        <button className={mode === 'subgroups' ? 'on' : ''} onClick={() => setMode('subgroups')}>
          Custom subgroups
        </button>
      </div>
      {mode === 'attribute' ? (
        <>
          <label className="field">
            Sensitive attribute
            <select value={sensitive} onChange={(e) => setSensitive(e.target.value)}>
              {features.map((c) => (
                <option key={c.name}>{c.name}</option>
              ))}
            </select>
          </label>
          {categorical ? (
            <div className="field">
              Privileged group (A)
              <div className="checks">
                {sensCol!.values!.map((v) => (
                  <label key={v}>
                    <input type="checkbox" checked={privileged.includes(v)} onChange={(e) => setPrivileged((p) => (e.target.checked ? [...p, v] : p.filter((x) => x !== v)))} />
                    {v}
                  </label>
                ))}
              </div>
            </div>
          ) : (
            <label className="field">
              Privileged group (A): {sensitive} ≥
              <input type="number" value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} />
            </label>
          )}
        </>
      ) : (
        <>
          <Conditions title="Group A (reference)" conds={groupA} columns={features} onChange={setGroupA} />
          <Conditions title="Group B (compared)" conds={groupB} columns={features} onChange={setGroupB} />
        </>
      )}
      <div className="row">
        <label className="field">
          Classifier
          <select value={classifier} onChange={(e) => setClassifier(e.target.value as EvaluationSettings['classifier'])}>
            {CLASSIFIERS.map(([k, n]) => (
              <option key={k} value={k}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Favorable {label}
          <select value={favorable} onChange={(e) => setFavorable(e.target.value)}>
            {labelCol?.values?.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
      </div>
      <button className="primary" disabled={busy || (mode === 'attribute' && categorical && privileged.length === 0)} onClick={submit}>
        {busy ? 'Evaluating…' : 'Evaluate fairness'}
      </button>
    </div>
  )
}
