/**
 * tool_6 reference manager: references derived from the outline (refreshed on every change).
 * Process 6: [human select] a reference -> [tool_6 execute] open it in the reader (paper_2).
 */
import { useState } from 'react';
import type { Reference } from '../types';

export function ReferencesPanel({ references, onOpen }: { references: Reference[]; onOpen: (r: Reference) => Promise<void> }) {
  const [loading, setLoading] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'source' | 'cited'>('all');
  const shown = references.filter((r) => filter === 'all' || r.role === filter);
  return (
    <div className="references">
      <div className="sub-head">
        <h3>References ({references.length})</h3>
        <div className="seg">
          {(['all', 'source', 'cited'] as const).map((f) => (
            <button key={f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>
              {f === 'source' ? 'citing papers' : f === 'cited' ? 'cited papers' : 'all'}
            </button>
          ))}
        </div>
      </div>
      {!references.length && <p className="hint">Papers cited in your outline are collected here automatically.</p>}
      <ul>
        {shown.map((r) => (
          <li key={r.key}>
            <button
              className="ref"
              disabled={loading === r.key}
              title="Open in the reader"
              onClick={async () => {
                setLoading(r.key);
                await onOpen(r).finally(() => setLoading(null));
              }}
            >
              <span className={`role ${r.role}`}>{r.role === 'source' ? 'citing' : 'cited'}</span>
              <span className="ref-title">{loading === r.key ? 'Opening… ' : ''}{r.title}</span>
              {r.detail && <small>{r.detail}</small>}
              <small className="muted">{r.contextIds.length} sentence(s) in outline</small>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
