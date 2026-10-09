import { useEffect, useRef, useState } from 'react'
import { pointsInPolygon } from '../filter'
import type { Paper, Point } from '../types'

/**
 * canvas_1 / filtered_canvas_1 / highlighted_canvas_1 / similarity_canvas_1:
 * scatterplot of the 2-D projection. Click a point or drag a lasso
 * (process 5, [human select] -> canvas_selection_1).
 */
interface Props {
  papers: Paper[]
  points: Point[]
  visible: Set<number> | null
  selected: Set<number>
  seeds: number[]
  scores: Map<number, number> | null
  venueColor: (venue: string) => string
  onSelect: (ids: number[], additive: boolean) => void
}

const PAD = 14

export function Scatterplot({ papers, points, visible, selected, seeds, scores, venueColor, onSelect }: Props) {
  const wrap = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [size, setSize] = useState({ w: 400, h: 400 })
  const [lasso, setLasso] = useState<Point[] | null>(null)
  const [hover, setHover] = useState<{ id: number; x: number; y: number } | null>(null)

  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }))
    if (wrap.current) ro.observe(wrap.current)
    return () => ro.disconnect()
  }, [])

  const sx = (x: number) => PAD + x * (size.w - 2 * PAD)
  const sy = (y: number) => PAD + (1 - y) * (size.h - 2 * PAD)
  const inv = ([x, y]: Point): Point => [(x - PAD) / (size.w - 2 * PAD), 1 - (y - PAD) / (size.h - 2 * PAD)]

  useEffect(() => {
    const c = canvas.current
    if (!c) return
    const dpr = window.devicePixelRatio || 1
    c.width = size.w * dpr
    c.height = size.h * dpr
    const g = c.getContext('2d')!
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.clearRect(0, 0, size.w, size.h)
    const maxScore = scores ? Math.max(...scores.values()) : 1
    const minScore = scores ? Math.min(...scores.values()) : 0
    const order = points.map((_, i) => i)
    // draw emphasised points last
    const rank = (i: number) => (seeds.includes(i) ? 4 : selected.has(i) ? 3 : scores?.has(i) ? 2 : !visible || visible.has(i) ? 1 : 0)
    order.sort((a, b) => rank(a) - rank(b))
    for (const i of order) {
      const [x, y] = points[i]
      const dim = (visible && !visible.has(i)) || (scores && !scores.has(i) && !seeds.includes(i))
      g.globalAlpha = dim ? 0.15 : 0.9
      g.beginPath()
      let r = 3.5
      if (scores?.has(i)) {
        const t = maxScore === minScore ? 1 : (scores.get(i)! - minScore) / (maxScore - minScore)
        r = 4 + 3 * t
        g.fillStyle = `rgba(37, 99, 235, ${0.35 + 0.65 * t})`
      } else {
        g.fillStyle = venueColor(papers[i].venue)
      }
      g.arc(sx(x), sy(y), r, 0, Math.PI * 2)
      g.fill()
      if (selected.has(i)) {
        g.globalAlpha = 1
        g.strokeStyle = '#ea580c'
        g.lineWidth = 2
        g.stroke()
      }
      if (seeds.includes(i)) {
        g.globalAlpha = 1
        g.beginPath()
        g.arc(sx(x), sy(y), 8, 0, Math.PI * 2)
        g.strokeStyle = '#111827'
        g.lineWidth = 2.5
        g.stroke()
      }
    }
    g.globalAlpha = 1
    if (lasso && lasso.length > 1) {
      g.beginPath()
      g.moveTo(lasso[0][0], lasso[0][1])
      lasso.forEach(([x, y]) => g.lineTo(x, y))
      g.closePath()
      g.fillStyle = 'rgba(234, 88, 12, 0.08)'
      g.fill()
      g.strokeStyle = '#ea580c'
      g.setLineDash([4, 3])
      g.lineWidth = 1.5
      g.stroke()
      g.setLineDash([])
    }
    if (hover) {
      g.beginPath()
      g.arc(sx(points[hover.id][0]), sy(points[hover.id][1]), 7, 0, Math.PI * 2)
      g.strokeStyle = '#111827'
      g.lineWidth = 1
      g.stroke()
    }
  }, [points, visible, selected, seeds, scores, size, lasso, hover, papers])

  const local = (e: React.PointerEvent): Point => {
    const r = canvas.current!.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top]
  }
  const nearest = ([mx, my]: Point): number | null => {
    let best: number | null = null
    let bd = 64
    points.forEach(([x, y], i) => {
      const d = (sx(x) - mx) ** 2 + (sy(y) - my) ** 2
      if (d < bd) { bd = d; best = i }
    })
    return best
  }

  return (
    <div className="scatter" ref={wrap}>
      <canvas
        ref={canvas}
        style={{ width: size.w, height: size.h }}
        onPointerDown={(e) => { canvas.current!.setPointerCapture(e.pointerId); setLasso([local(e)]) }}
        onPointerMove={(e) => {
          const p = local(e)
          if (lasso) setLasso([...lasso, p])
          else {
            const i = nearest(p)
            setHover(i === null ? null : { id: i, x: p[0], y: p[1] })
          }
        }}
        onPointerUp={(e) => {
          if (!lasso) return
          const [x0, y0] = lasso[0]
          const travelled = lasso.reduce((m, [x, y]) => Math.max(m, Math.abs(x - x0) + Math.abs(y - y0)), 0)
          if (travelled < 5) {
            const i = nearest(local(e))
            onSelect(i === null ? [] : [i], e.shiftKey)
          } else {
            onSelect(pointsInPolygon(points, lasso.map(inv)), e.shiftKey)
          }
          setLasso(null)
        }}
        onPointerLeave={() => setHover(null)}
      />
      {hover && !lasso && (
        <div className="tooltip" style={{ left: Math.min(hover.x + 12, size.w - 260), top: hover.y + 12 }}>
          <b>{papers[hover.id].title}</b>
          <div>{papers[hover.id].authors.slice(0, 3).join(', ')}{papers[hover.id].authors.length > 3 ? ' et al.' : ''} · {papers[hover.id].year}</div>
        </div>
      )}
    </div>
  )
}
