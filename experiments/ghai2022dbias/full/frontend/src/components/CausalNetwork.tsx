import { useEffect, useMemo, useRef, useState } from 'react'
import type { CausalModel, Focus, GraphEdge } from '../api'

type Pos = Record<string, { x: number; y: number }>

const W = 760
const H = 520
const R = 30

/** Layered layout: column = longest directed path from a root. */
export function layout(model: CausalModel): Pos {
  const parents: Record<string, string[]> = Object.fromEntries(model.nodes.map((n) => [n, []]))
  model.edges.filter((e) => e.directed).forEach((e) => parents[e.target].push(e.source))
  const depth: Record<string, number> = {}
  const visit = (n: string, stack: Set<string>): number => {
    if (depth[n] !== undefined) return depth[n]
    if (stack.has(n)) return 0
    stack.add(n)
    const d = parents[n].length ? Math.max(...parents[n].map((p) => visit(p, stack) + 1)) : 0
    stack.delete(n)
    depth[n] = d
    return d
  }
  model.nodes.forEach((n) => visit(n, new Set()))
  const layers: string[][] = []
  model.nodes.forEach((n) => (layers[depth[n]] ||= []).push(n))
  const pos: Pos = {}
  const cols = layers.length
  // barycenter ordering: sort each layer by the mean index of its neighbours in the previous layer
  const index: Record<string, number> = {}
  layers.forEach((layer, i) => {
    if (i > 0) {
      const bary = (n: string) => {
        const ps = parents[n].filter((p) => index[p] !== undefined)
        return ps.length ? ps.reduce((s, p) => s + index[p], 0) / ps.length : Number.MAX_SAFE_INTEGER
      }
      layer.sort((a, b) => bary(a) - bary(b))
    }
    layer.forEach((n, j) => (index[n] = (j + 0.5) / layer.length))
  })
  layers.forEach((layer, i) => {
    layer.forEach((n, j) => {
      pos[n] = {
        x: cols === 1 ? W / 2 : 70 + (i * (W - 140)) / (cols - 1),
        y: ((j + 1) * H) / (layer.length + 1) + (i % 2 ? 18 : -18),
      }
    })
  })
  return pos
}

function edgeColor(w: number | null) {
  if (w === null) return '#9aa0a6'
  return w >= 0 ? '#2b6cb0' : '#dd6b20'
}

type Props = {
  model: CausalModel
  reference?: CausalModel | null // refined model, to show deleted / changed edges in Debias mode
  label?: string
  focus: Focus | null
  onFocus: (f: Focus | null) => void
  highlight?: string[] | null
  affected?: string[]
}

export default function CausalNetwork({ model, reference, label, focus, onFocus, highlight, affected }: Props) {
  const [pos, setPos] = useState<Pos>(() => layout(model))
  const drag = useRef<{ id: string; moved: boolean } | null>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const nodeKey = model.nodes.join('|')

  // new node set (new dataset) -> new layout; edits keep positions stable
  useEffect(() => setPos(layout(model)), [nodeKey]) // eslint-disable-line react-hooks/exhaustive-deps

  const pathEdges = useMemo(() => {
    const s = new Set<string>()
    highlight?.slice(1).forEach((n, i) => s.add(`${highlight[i]}>${n}`))
    return s
  }, [highlight])

  const refMap = useMemo(() => {
    const m = new Map<string, GraphEdge>()
    reference?.edges.forEach((e) => m.set(`${e.source}>${e.target}`, e))
    return m
  }, [reference])
  const deleted = reference
    ? reference.edges.filter((e) => !model.edges.some((m) => m.source === e.source && m.target === e.target))
    : []

  const toSvg = (ev: React.PointerEvent) => {
    const r = svgRef.current!.getBoundingClientRect()
    return { x: ((ev.clientX - r.left) / r.width) * W, y: ((ev.clientY - r.top) / r.height) * H }
  }

  const line = (e: { source: string; target: string }, pad = R + 4) => {
    const a = pos[e.source]
    const b = pos[e.target]
    if (!a || !b) return null
    const dx = b.x - a.x
    const dy = b.y - a.y
    const len = Math.hypot(dx, dy) || 1
    return {
      x1: a.x + (dx / len) * R,
      y1: a.y + (dy / len) * R,
      x2: b.x - (dx / len) * pad,
      y2: b.y - (dy / len) * pad,
      mx: (a.x + b.x) / 2,
      my: (a.y + b.y) / 2,
    }
  }

  const isFocusEdge = (e: GraphEdge) =>
    focus?.kind === 'edge' && focus.source === e.source && focus.target === e.target

  return (
    <svg
      ref={svgRef}
      className="network"
      viewBox={`0 0 ${W} ${H}`}
      onPointerMove={(ev) => {
        if (!drag.current) return
        drag.current.moved = true
        const p = toSvg(ev)
        setPos((old) => ({ ...old, [drag.current!.id]: { x: Math.max(R, Math.min(W - R, p.x)), y: Math.max(R, Math.min(H - R, p.y)) } }))
      }}
      onPointerUp={() => (drag.current = null)}
      onPointerLeave={() => (drag.current = null)}
      onClick={() => onFocus(null)}
    >
      <defs>
        {['#2b6cb0', '#dd6b20', '#9aa0a6', '#d69e2e'].map((c) => (
          <marker key={c} id={`arrow${c.slice(1)}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="11" markerHeight="11" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" fill={c} />
          </marker>
        ))}
      </defs>

      {deleted.map((e) => {
        const l = line(e, R)
        return l ? (
          <line key={`del-${e.source}-${e.target}`} {...l} className="edge-deleted">
            <title>deleted: {e.source} → {e.target}</title>
          </line>
        ) : null
      })}

      {model.edges.map((e) => {
        const l = line(e)
        if (!l) return null
        const key = `${e.source}>${e.target}`
        const onPath = pathEdges.has(key)
        const color = onPath ? '#d69e2e' : edgeColor(e.directed ? e.weight : null)
        const before = refMap.get(key)
        const changed = reference && (!before || Math.abs((before.weight ?? 0) - (e.weight ?? 0)) > 1e-9)
        const width = e.directed ? 1.5 + Math.min(8, Math.abs(e.weight ?? 0) * 10) : 2
        return (
          <g
            key={key}
            className={`edge ${isFocusEdge(e) ? 'focused' : ''}`}
            onClick={(ev) => {
              ev.stopPropagation()
              onFocus({ kind: 'edge', source: e.source, target: e.target })
            }}
          >
            <line x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} stroke="transparent" strokeWidth={16} />
            {isFocusEdge(e) && <line x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} className="edge-halo" strokeWidth={width + 8} />}
            <line
              x1={l.x1}
              y1={l.y1}
              x2={l.x2}
              y2={l.y2}
              stroke={color}
              strokeWidth={onPath ? width + 2 : width}
              strokeDasharray={e.directed ? undefined : '6 5'}
              markerEnd={e.directed ? `url(#arrow${color.slice(1)})` : undefined}
            />
            {e.directed && e.weight !== null && (
              <text x={l.mx} y={l.my - 6} className={`edge-label ${changed ? 'changed' : ''}`}>
                {changed && before ? `${before.weight?.toFixed(2)}→` : changed ? 'new ' : ''}
                {e.weight.toFixed(2)}
              </text>
            )}
            <title>
              {e.source} {e.directed ? '→' : '—'} {e.target}
              {e.weight !== null ? ` (strength ${e.weight})` : ' (undirected — orient it)'}
            </title>
          </g>
        )
      })}

      {model.nodes.map((n) => {
        const p = pos[n]
        if (!p) return null
        const focused = focus?.kind === 'node' && focus.id === n
        const cls = ['node', focused ? 'focused' : '', n === label ? 'label-node' : '', affected?.includes(n) ? 'affected' : '', highlight?.includes(n) ? 'on-path' : '']
        return (
          <g
            key={n}
            className={cls.join(' ')}
            transform={`translate(${p.x},${p.y})`}
            onPointerDown={(ev) => {
              ev.stopPropagation()
              ;(ev.target as Element).setPointerCapture?.(ev.pointerId)
              drag.current = { id: n, moved: false }
            }}
            onPointerUp={(ev) => {
              ev.stopPropagation()
              const moved = drag.current?.moved
              drag.current = null
              if (!moved) onFocus({ kind: 'node', id: n })
            }}
            onClick={(ev) => ev.stopPropagation()}
          >
            <circle r={R} />
            <text dy="0.35em">{n.length > 11 ? n.slice(0, 10) + '…' : n}</text>
            <title>{n}{n === label ? ' (label)' : ''}{affected?.includes(n) ? ' — regenerated by the simulation' : ''}</title>
          </g>
        )
      })}
    </svg>
  )
}
