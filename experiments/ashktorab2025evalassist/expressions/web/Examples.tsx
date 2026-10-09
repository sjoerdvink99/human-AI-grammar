// Process 5: [human select] an example case -> [tool extract] criteria + responses.
import { useEffect, useState } from 'react';
import type { ExampleCase } from '../shared/types.ts';

export function Examples({ onUse }: { onUse: (ex: ExampleCase) => void }) {
  const [cases, setCases] = useState<ExampleCase[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    fetch('/api/examples')
      .then((r) => r.json())
      .then(setCases)
      .catch((e) => setError(String(e)));
  }, []);
  if (error) return <div className="error">{error}</div>;
  if (!cases) return <p className="muted pad">Loading examples…</p>;
  return (
    <div className="examples">
      <p className="hint">Pick an example to load its criteria and responses into the matching workspace. This replaces the current criteria and responses there (earlier rounds stay in history).</p>
      <div className="grid">
        {cases.map((c) => (
          <button key={c.id} className="example" onClick={() => onUse(c)}>
            <span className={`tag ${c.mode}`}>{c.mode === 'direct' ? 'Direct assessment' : 'Pairwise comparison'}</span>
            <b>{c.title}</b>
            <span className="muted">{c.summary}</span>
            <span className="muted small">
              {c.responses.length} responses{c.mode === 'direct' ? ` · options: ${c.criteria.options.map((o) => o.name).join(', ')}` : ''}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
