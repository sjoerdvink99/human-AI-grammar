import type { Filters } from '../types'

/** Process 2, [human specify] -> filters_1. */
interface Props {
  filters: Filters
  years: [number, number]
  onChange: (f: Filters) => void
}

export function FilterBar({ filters, years, onChange }: Props) {
  const chips: [keyof Filters, string][] = [
    ...filters.venues.map((v) => ['venues', v] as [keyof Filters, string]),
    ...filters.keywords.map((v) => ['keywords', v] as [keyof Filters, string]),
    ...filters.authors.map((v) => ['authors', v] as [keyof Filters, string]),
  ]
  const yearOpts = Array.from({ length: years[1] - years[0] + 1 }, (_, i) => years[0] + i)
  return (
    <div className="filter-bar">
      <input
        type="search"
        placeholder="Search titles, abstracts, authors, keywords…"
        value={filters.text}
        onChange={(e) => onChange({ ...filters, text: e.target.value })}
      />
      <label>
        Years
        <select value={filters.yearMin ?? ''} onChange={(e) => onChange({ ...filters, yearMin: e.target.value ? +e.target.value : null })}>
          <option value="">from</option>
          {yearOpts.map((y) => <option key={y}>{y}</option>)}
        </select>
        <select value={filters.yearMax ?? ''} onChange={(e) => onChange({ ...filters, yearMax: e.target.value ? +e.target.value : null })}>
          <option value="">to</option>
          {yearOpts.map((y) => <option key={y}>{y}</option>)}
        </select>
      </label>
      {chips.map(([field, v]) => (
        <span key={`${field}:${v}`} className={`chip chip-${field}`}>
          {v}
          <button
            aria-label={`remove ${v}`}
            onClick={() => onChange({ ...filters, [field]: (filters[field] as string[]).filter((x) => x !== v) })}
          >×</button>
        </span>
      ))}
    </div>
  )
}
