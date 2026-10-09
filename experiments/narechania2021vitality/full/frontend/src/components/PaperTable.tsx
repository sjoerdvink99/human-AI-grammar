import { useState } from 'react'
import type { Paper } from '../types'

/**
 * Tabular view used for collection_table_1, filtered_table_1,
 * highlighted_collection_1, similarity_table_1 and abstract_results_1.
 */
export interface Row {
  paper: Paper
  score?: number
}

interface Props {
  rows: Row[]
  highlighted?: Set<number>
  seeds?: number[]
  saved: Set<number>
  onToggleSeed?: (id: number) => void
  onToggleSave: (id: number) => void
  showScore?: boolean
  compact?: boolean
  empty?: string
}

export function PaperTable({ rows, highlighted, seeds, saved, onToggleSeed, onToggleSave, showScore, compact, empty }: Props) {
  const [open, setOpen] = useState<number | null>(null)
  if (rows.length === 0) return <div className="muted pad">{empty ?? 'No papers.'}</div>
  return (
    <table className={`papers ${compact ? 'compact' : ''}`}>
      <thead>
        <tr>
          {onToggleSeed && <th title="Use as seed paper for similarity search">Seed</th>}
          <th title="Saved papers">Save</th>
          {showScore && <th>Score</th>}
          <th>Title</th>
          {!compact && <th>Authors</th>}
          {!compact && <th>Venue</th>}
          <th>Year</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ paper: p, score }) => (
          <FragmentRow key={p.id}>
            <tr className={highlighted?.has(p.id) ? 'hl' : ''}>
              {onToggleSeed && (
                <td>
                  <button className={`icon ${seeds?.includes(p.id) ? 'on seed' : ''}`} onClick={() => onToggleSeed(p.id)} title="Toggle seed">◎</button>
                </td>
              )}
              <td>
                <button className={`icon ${saved.has(p.id) ? 'on save' : ''}`} onClick={() => onToggleSave(p.id)} title={saved.has(p.id) ? 'Remove from saved' : 'Save paper'}>
                  {saved.has(p.id) ? '★' : '☆'}
                </button>
              </td>
              {showScore && (
                <td className="score">
                  <span className="score-bar" style={{ width: `${Math.max(0, score ?? 0) * 40}px` }} />
                  {score?.toFixed(3)}
                </td>
              )}
              <td className="title" onClick={() => setOpen(open === p.id ? null : p.id)}>{p.title}</td>
              {!compact && <td className="authors">{p.authors.slice(0, 3).join(', ')}{p.authors.length > 3 ? ' et al.' : ''}</td>}
              {!compact && <td className="venue">{p.venue}</td>}
              <td>{p.year}</td>
            </tr>
            {open === p.id && (
              <tr className="detail">
                <td colSpan={7}>
                  <div className="authors-full">{p.authors.join(', ')}</div>
                  <p>{p.abstract}</p>
                  <div className="kw">{p.keywords.map((k) => <span key={k} className="chip">{k}</span>)}</div>
                  {p.doi && <a href={`https://doi.org/${p.doi}`} target="_blank" rel="noreferrer">doi:{p.doi}</a>}
                </td>
              </tr>
            )}
          </FragmentRow>
        ))}
      </tbody>
    </table>
  )
}

function FragmentRow({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
