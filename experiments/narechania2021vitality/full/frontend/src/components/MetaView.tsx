import { countBy } from '../filter'
import type { Filters, Paper } from '../types'

/** meta_view_1 / filtered_meta_1: summaries of keywords, authors, venues and years. */
interface Props {
  papers: Paper[]
  visible: Set<number> | null
  filters: Filters
  onToggle: (field: 'keywords' | 'authors' | 'venues', value: string) => void
  onYear: (year: number) => void
}

function Bars({ title, rows, total, active, onClick, limit = 12 }: {
  title: string
  rows: [string, number][]
  total: Map<string, number>
  active: (v: string) => boolean
  onClick: (v: string) => void
  limit?: number
}) {
  const max = Math.max(1, ...rows.map((r) => total.get(r[0]) ?? r[1]))
  return (
    <section className="meta-block">
      <h4>{title}</h4>
      {rows.slice(0, limit).map(([v, n]) => (
        <button key={v} className={`bar-row ${active(v) ? 'active' : ''}`} onClick={() => onClick(v)} title={`${v}: ${n} visible of ${total.get(v) ?? n}`}>
          <span className="bar-label">{v}</span>
          <span className="bar-track">
            <span className="bar-total" style={{ width: `${((total.get(v) ?? n) / max) * 100}%` }} />
            <span className="bar-fill" style={{ width: `${(n / max) * 100}%` }} />
          </span>
          <span className="bar-count">{n}</span>
        </button>
      ))}
      {rows.length === 0 && <div className="muted">none</div>}
    </section>
  )
}

export function MetaView({ papers, visible, filters, onToggle, onYear }: Props) {
  const all = {
    keywords: new Map(countBy(papers, null, (p) => p.keywords)),
    authors: new Map(countBy(papers, null, (p) => p.authors)),
    venues: new Map(countBy(papers, null, (p) => [p.venue])),
    years: new Map(countBy(papers, null, (p) => [p.year])),
  }
  const years = countBy(papers, visible, (p) => [p.year]).sort((a, b) => a[0].localeCompare(b[0]))
  return (
    <div className="meta-view">
      <Bars title="Venues" rows={countBy(papers, visible, (p) => [p.venue])} total={all.venues}
        active={(v) => filters.venues.includes(v)} onClick={(v) => onToggle('venues', v)} />
      <Bars title="Years" rows={years} total={all.years} limit={30}
        active={(v) => filters.yearMin === +v && filters.yearMax === +v} onClick={(v) => onYear(+v)} />
      <Bars title="Keywords" rows={countBy(papers, visible, (p) => p.keywords)} total={all.keywords} limit={18}
        active={(v) => filters.keywords.includes(v)} onClick={(v) => onToggle('keywords', v)} />
      <Bars title="Authors" rows={countBy(papers, visible, (p) => p.authors)} total={all.authors} limit={14}
        active={(v) => filters.authors.includes(v)} onClick={(v) => onToggle('authors', v)} />
    </div>
  )
}
