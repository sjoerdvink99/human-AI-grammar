// Process 4: r8 + r10 + r12 -[human select]-> r13
import { useState } from 'react';
import { api } from '../api.ts';
import type { ViewProps } from '../App.tsx';
import { ChipsEditor, ErrorLine, Step, useAsync } from '../components.tsx';

export function P4Descriptors({ db, setDb }: ViewProps) {
  const [chosen, setChosen] = useState<string[]>(db.descriptors);
  const [vocab, setVocab] = useState<string[]>(db.vocabulary);
  const a = useAsync();
  const v = useAsync();

  const count = (sets: { labels: string[] }[]) => {
    const m = new Map<string, number>();
    for (const s of sets) for (const l of s.labels) m.set(l, (m.get(l) ?? 0) + 1);
    return [...m].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]));
  };
  const sources = [
    { id: 'r8', title: 'Image labels', list: count(db.labels.image) },
    { id: 'r10', title: 'Sound labels', list: count(db.labels.sound) },
    { id: 'r12', title: 'Descriptor vocabulary', list: db.vocabulary.map((l) => [l, 0] as [string, number]) },
  ];
  const toggle = (l: string) => setChosen((c) => (c.includes(l) ? c.filter((x) => x !== l) : [...c, l]));
  const dirty = JSON.stringify(chosen) !== JSON.stringify(db.descriptors);

  return (
    <div>
      <Step id="r8 + r10 + r12 → r13" actor="human select" title="Choose the descriptors people will rate images and sounds on">
        <div className="columns">
          {sources.map((s) => (
            <div key={s.id} className="col">
              <h4>
                {s.title} <small>{s.id}</small>
              </h4>
              {s.list.length === 0 && <p className="muted">none yet</p>}
              <div className="pick">
                {s.list.map(([l, n]) => (
                  <button key={l} className={chosen.includes(l) ? 'on' : 'ghost'} onClick={() => toggle(l)}>
                    {l}
                    {n > 0 && <small> ×{n}</small>}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
        <h4>Selected descriptors (r13)</h4>
        <div className="pick">
          {chosen.length === 0 && <span className="muted">nothing selected</span>}
          {chosen.map((l) => (
            <span key={l} className="chip">
              {l}
              <button onClick={() => toggle(l)}>×</button>
            </span>
          ))}
        </div>
        <div className="row">
          <button
            disabled={!dirty || a.busy}
            onClick={() =>
              a.run(async () => {
                const d = await api.put<string[]>('/api/descriptors', { descriptors: chosen });
                setDb((x) => ({ ...x, descriptors: d }));
              })
            }
          >
            Save selection
          </button>
          {!dirty && db.descriptors.length > 0 && <span className="badge ok">saved</span>}
        </div>
        <ErrorLine error={a.error} />
      </Step>
      <details className="vocab-edit">
        <summary>Edit the descriptor vocabulary (r12)</summary>
        <ChipsEditor value={vocab} onChange={setVocab} placeholder="add descriptor, Enter" />
        <button
          disabled={v.busy}
          onClick={() =>
            v.run(async () => {
              const list = await api.put<string[]>('/api/vocabulary', { vocabulary: vocab });
              setDb((x) => ({ ...x, vocabulary: list }));
              setVocab(list);
            })
          }
        >
          Save vocabulary
        </button>
        <ErrorLine error={v.error} />
      </details>
    </div>
  );
}
