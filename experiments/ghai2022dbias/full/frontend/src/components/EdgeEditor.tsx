import { useState } from 'react'
import type { CausalModel, EdgeEdit, Focus } from '../api'

type Props = {
  mode: 'refine' | 'debias'
  model: CausalModel
  focus: Focus | null
  busy: boolean
  onEdit: (e: EdgeEdit) => void
}

function WeightControl({ weight, onSet, busy }: { weight: number; onSet: (w: number) => void; busy: boolean }) {
  const [w, setW] = useState(weight)
  return (
    <div className="row">
      <button disabled={busy} onClick={() => onSet(+(weight * 0.5).toFixed(4))} title="halve the strength">
        Weaken ×0.5
      </button>
      <button disabled={busy} onClick={() => onSet(+(weight * 1.5).toFixed(4))} title="increase the strength by half">
        Strengthen ×1.5
      </button>
      <input type="range" min={-1.5} max={1.5} step={0.01} value={w} onChange={(e) => setW(Number(e.target.value))} onPointerUp={() => w !== weight && onSet(w)} onKeyUp={() => w !== weight && onSet(w)} />
      <span className="mono">{w.toFixed(2)}</span>
    </div>
  )
}

/** human modify: the edge operations of process 2 (refine) and process 6 (debias). */
export default function EdgeEditor({ mode, model, focus, busy, onEdit }: Props) {
  const [addTarget, setAddTarget] = useState('')
  if (!focus) return <p className="muted small">Select an edge to edit it, or a node to add an edge from it. Drag nodes to rearrange.</p>

  if (focus.kind === 'node') {
    const candidates = model.nodes.filter((n) => n !== focus.id && !model.edges.some((e) => (e.source === focus.id && e.target === n) || (e.source === n && e.target === focus.id)))
    const t = candidates.includes(addTarget) ? addTarget : candidates[0] ?? ''
    return (
      <div className="row">
        <span>
          Add edge <b>{focus.id}</b> →
        </span>
        <select value={t} onChange={(e) => setAddTarget(e.target.value)}>
          {candidates.map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
        <button disabled={busy || !t} onClick={() => onEdit({ op: 'add', source: focus.id, target: t })}>
          Add edge
        </button>
      </div>
    )
  }

  const e = model.edges.find((x) => x.source === focus.source && x.target === focus.target)
  if (!e) return <p className="muted small">This edge no longer exists.</p>
  return (
    <div>
      <div className="row">
        <span>
          <b>{e.source}</b> {e.directed ? '→' : '—'} <b>{e.target}</b>
          {e.weight !== null && <span className="mono"> strength {e.weight.toFixed(3)}</span>}
        </span>
        <button className="danger" disabled={busy} onClick={() => onEdit({ op: 'delete', source: e.source, target: e.target })}>
          Delete
        </button>
        {mode === 'refine' &&
          (e.directed ? (
            <button disabled={busy} onClick={() => onEdit({ op: 'reverse', source: e.source, target: e.target })}>
              Reverse
            </button>
          ) : (
            <>
              <button disabled={busy} onClick={() => onEdit({ op: 'orient', source: e.source, target: e.target })}>
                Orient {e.source} → {e.target}
              </button>
              <button disabled={busy} onClick={() => onEdit({ op: 'orient', source: e.target, target: e.source })}>
                Orient {e.target} → {e.source}
              </button>
            </>
          ))}
      </div>
      {mode === 'debias' && e.weight !== null && (
        <WeightControl key={`${e.source}>${e.target}:${e.weight}`} weight={e.weight} busy={busy} onSet={(w) => onEdit({ op: 'set_weight', source: e.source, target: e.target, weight: w })} />
      )}
    </div>
  )
}
