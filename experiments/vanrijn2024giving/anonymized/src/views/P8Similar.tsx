// Process 8: r1* + r3* -[human select]-> r19 -[tool_3 match]-> r20* + r21*
import { useState } from 'react';
import type { MatchResult } from '../../shared/types.ts';
import { api } from '../api.ts';
import type { ViewProps } from '../App.tsx';
import { Bar, ErrorLine, Step, useAsync } from '../components.tsx';

export function P8Similar({ db }: ViewProps) {
  const [selected, setSelected] = useState<string | null>(null); // r19
  const [results, setResults] = useState<MatchResult[]>([]);
  const a = useAsync();
  const select = (id: string) => {
    setSelected(id);
    a.run(async () => setResults(await api.post<MatchResult[]>('/api/match/record', { itemId: id })));
  };
  return (
    <div className="split">
      <Step id="r1 + r3 → r19" actor="human select" title="Pick an image">
        <div className="gallery">
          {db.items.map((it) => (
            <button key={it.id} className={'thumb ' + (selected === it.id ? 'on' : '')} onClick={() => select(it.id)}>
              <img src={it.image} alt={it.record.title} />
              <span>{it.record.title}</span>
            </button>
          ))}
        </div>
      </Step>
      <Step id="r19 + r3 → r20 + r21" actor="tool_3 match" title="Records most similar to the selection">
        {!selected && <p className="muted">Select an image on the left.</p>}
        {a.busy && <p className="spinner">Matching…</p>}
        <ErrorLine error={a.error} />
        <ResultList db={db} results={results} />
      </Step>
    </div>
  );
}

export function ResultList({ db, results }: { db: ViewProps['db']; results: MatchResult[] }) {
  return (
    <ol className="results">
      {results.map((r) => {
        const it = db.items.find((i) => i.id === r.itemId);
        return (
          <li key={r.itemId}>
            {it && <img src={it.image} alt="" />}
            <div>
              <b>{r.record.title}</b>
              <p className="meta">
                {[r.record.creator, r.record.year, r.record.medium, r.record.style].filter(Boolean).join(' · ')}
              </p>
              <Bar label="score" value={r.score} />
              <p className="detail">
                {Object.entries(r.detail)
                  .map(([k, v]) => `${k} ${v}`)
                  .join(' · ')}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
