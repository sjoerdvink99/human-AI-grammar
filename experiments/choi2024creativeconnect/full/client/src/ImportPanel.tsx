// Process 1: import a reference, show the analysis, let the designer select keywords (human select),
// then compose the reference and chosen keywords onto the mood board (tool_4 compose).
import { useState } from 'react';
import type { Job, ReferenceAnalysis } from '../../shared/types.ts';
import { importReference, pollJob } from './api.ts';
import { JobProgress } from './JobProgress.tsx';
import { ArrangementOverlay } from './ArrangementOverlay.tsx';
import type { Action } from './state.ts';

interface Pending {
  key: string;
  name: string;
  job?: Job<ReferenceAnalysis>;
  error?: string;
  chosen: string[];
}

export function ImportPanel({ dispatch }: { dispatch: (a: Action) => void }) {
  const [pending, setPending] = useState<Pending[]>([]);
  const update = (key: string, patch: Partial<Pending>) => setPending((ps) => ps.map((p) => (p.key === key ? { ...p, ...patch } : p)));

  const onFiles = async (files: FileList | null) => {
    for (const file of Array.from(files ?? [])) {
      const key = Math.random().toString(36).slice(2);
      setPending((ps) => [...ps, { key, name: file.name, chosen: [] }]);
      try {
        const job = await importReference(file);
        await pollJob(job, (j) => update(key, { job: j }));
      } catch (e) {
        update(key, { error: (e as Error).message });
      }
    }
  };

  return (
    <div className="panel-body">
      <p className="hint">Import reference images. Each is captioned region by region, keywords are extracted, and the main arrangement is detected.</p>
      <label className="file-drop">
        <input type="file" accept="image/*" multiple onChange={(e) => { onFiles(e.target.files); e.target.value = ''; }} />
        <span>＋ Import reference image(s)</span>
      </label>

      {pending.map((p) => {
        const a = p.job?.status === 'done' ? p.job.result : undefined;
        return (
          <div className="card" key={p.key}>
            <div className="card-title">{p.name}</div>
            {p.job && p.job.status !== 'done' && <JobProgress steps={p.job.steps} />}
            {p.error && (
              <div className="error">
                {p.error}{' '}
                <button onClick={() => setPending((ps) => ps.filter((x) => x.key !== p.key))}>Dismiss</button>
              </div>
            )}
            {a && (
              <>
                <div className="analysis-image">
                  <img src={a.reference.url} alt={a.captions[0]?.text} />
                  <ArrangementOverlay boxes={a.arrangement.boxes} />
                </div>
                <details>
                  <summary>Captions ({a.captions.length})</summary>
                  <ul className="captions">
                    {a.captions.map((c) => (
                      <li key={c.region}>
                        <b>{c.region}</b>: {c.text}
                      </li>
                    ))}
                  </ul>
                </details>
                <div className="row-between">
                  <span className="label">Choose useful keywords</span>
                  <span>
                    <button onClick={() => update(p.key, { chosen: a.keywords })}>All</button>{' '}
                    <button onClick={() => update(p.key, { chosen: [] })}>None</button>
                  </span>
                </div>
                <div className="chips">
                  {a.keywords.map((k) => (
                    <button
                      key={k}
                      className={`chip ${p.chosen.includes(k) ? 'on' : ''}`}
                      onClick={() => update(p.key, { chosen: p.chosen.includes(k) ? p.chosen.filter((x) => x !== k) : [...p.chosen, k] })}
                    >
                      {k}
                    </button>
                  ))}
                </div>
                <div className="row-end">
                  <button onClick={() => setPending((ps) => ps.filter((x) => x.key !== p.key))}>Discard</button>
                  <button
                    className="primary"
                    onClick={() => {
                      dispatch({ type: 'composeImport', analysis: a, keywords: p.chosen });
                      setPending((ps) => ps.filter((x) => x.key !== p.key));
                    }}
                  >
                    Add to mood board ({p.chosen.length})
                  </button>
                </div>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
