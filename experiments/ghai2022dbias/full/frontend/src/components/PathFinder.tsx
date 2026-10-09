import { useState } from 'react'
import type { CausalPath } from '../api'

type Props = {
  nodes: string[]
  defaultOutcome?: string
  paths: CausalPath[] | null
  onFind: (source: string, outcome: string) => void
  highlighted: number | null
  onHighlight: (i: number | null) => void
}

/** Process 4: endpoints_1 (human select) -> causal_paths_1* (tool_4). */
export default function PathFinder({ nodes, defaultOutcome, paths, onFind, highlighted, onHighlight }: Props) {
  const [source, setSource] = useState('')
  const [outcome, setOutcome] = useState(defaultOutcome ?? '')
  const out = outcome || defaultOutcome || ''
  return (
    <div className="pathfinder">
      <div className="row">
        <select value={source} onChange={(e) => setSource(e.target.value)}>
          <option value="">source…</option>
          {nodes.map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
        <span>⇝</span>
        <select value={out} onChange={(e) => setOutcome(e.target.value)}>
          <option value="">outcome…</option>
          {nodes.map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
        <button disabled={!source || !out || source === out} onClick={() => onFind(source, out)}>
          Find Paths
        </button>
      </div>
      {paths && (
        <ul className="paths">
          {paths.length === 0 && <li className="muted">No directed path.</li>}
          {paths.map((p, i) => (
            <li
              key={p.nodes.join('>')}
              className={highlighted === i ? 'active' : ''}
              onMouseEnter={() => onHighlight(i)}
              onClick={() => onHighlight(highlighted === i ? null : i)}
            >
              {p.nodes.join(' → ')} <span className="muted">effect {p.effect.toFixed(3)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
