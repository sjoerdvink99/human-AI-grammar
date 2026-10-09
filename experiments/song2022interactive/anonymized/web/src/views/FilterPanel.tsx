// Process 5: [human specify] r15 → [tool select] r16 → [tool translate] r17.
import { useMemo, useState } from 'react';
import { ATOM_LABELS, type Graph, type MatchFilter } from '../../../shared/types.ts';
import { filterMatches } from '../../../shared/tools.ts';
import { MatchGallery } from './MatchGallery.tsx';

export function FilterPanel({ r8 }: { r8: Graph[] }) {
  const maxN = Math.max(1, ...r8.map((g) => g.nodes.length));
  const [form, setForm] = useState<MatchFilter>({ minNodes: 0, maxNodes: maxN, mustContainLabel: '', nameContains: '' });
  const [r15, setR15] = useState<MatchFilter | null>(null); // committed on Apply
  const r16 = useMemo(() => (r15 ? filterMatches(r15, r8) : null), [r15, r8]);
  return (
    <div>
      <form
        className="filter-form"
        onSubmit={(e) => {
          e.preventDefault();
          setR15({ ...form });
        }}
      >
        <label>
          nodes ≥ <input type="number" min={0} value={form.minNodes} onChange={(e) => setForm({ ...form, minNodes: +e.target.value })} />
        </label>
        <label>
          nodes ≤ <input type="number" min={0} value={form.maxNodes} onChange={(e) => setForm({ ...form, maxNodes: +e.target.value })} />
        </label>
        <label>
          contains atom
          <select value={form.mustContainLabel} onChange={(e) => setForm({ ...form, mustContainLabel: e.target.value })}>
            <option value="">any</option>
            {ATOM_LABELS.map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
        </label>
        <label>
          name contains <input value={form.nameContains} onChange={(e) => setForm({ ...form, nameContains: e.target.value })} />
        </label>
        <button type="submit">Apply filter</button>
        {r15 && (
          <button type="button" className="secondary" onClick={() => setR15(null)}>
            Clear
          </button>
        )}
      </form>
      {r16 && (
        <>
          <p className="muted">
            {r16.length} of {r8.length} matches pass the filter
          </p>
          <MatchGallery graphs={r16} />
        </>
      )}
    </div>
  );
}
