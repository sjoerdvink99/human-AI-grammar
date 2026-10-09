// trope_database (artifact tabular) shown as a searchable table.
import { useMemo, useState } from 'react';
import type { Trope } from '../../shared/types.ts';

interface Props {
  tropes: Trope[];
  onUseAsSeed?: (trope: Trope, mode: 'combine' | 'transform') => void;
  onUseAsAdditive?: (trope: Trope) => void;
}

export function TropeTable({ tropes, onUseAsSeed, onUseAsAdditive }: Props) {
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const cats = useMemo(() => [...new Set(tropes.map((t) => t.category))].sort(), [tropes]);
  const rows = tropes.filter(
    (t) =>
      (!cat || t.category === cat) &&
      (!q || `${t.name} ${t.description} ${t.example}`.toLowerCase().includes(q.toLowerCase())),
  );
  return (
    <div className="trope-table">
      <div className="editor-row">
        <input placeholder="Search tropes…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Category">
          <option value="">All categories</option>
          {cats.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </div>
      <p className="muted small">
        {rows.length} of {tropes.length} tropes
      </p>
      <table>
        <thead>
          <tr>
            <th>Trope</th>
            <th>Category</th>
            <th>Description</th>
            {onUseAsSeed && <th />}
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => (
            <tr key={t.id}>
              <td className="nowrap">
                <strong>{t.name}</strong>
              </td>
              <td>
                <span className="cat-chip">{t.category}</span>
              </td>
              <td>
                {t.description}
                <div className="muted small">e.g. {t.example}</div>
              </td>
              {onUseAsSeed && (
                <td className="nowrap actions">
                  <button className="ghost small" onClick={() => onUseAsSeed(t, 'combine')}>Seed · Combine</button>
                  {onUseAsAdditive && <button className="ghost small" onClick={() => onUseAsAdditive(t)}>Additive · Combine</button>}
                  <button className="ghost small" onClick={() => onUseAsSeed(t, 'transform')}>Seed · Transform</button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
