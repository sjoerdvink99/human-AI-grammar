// Process 1: r1 + r2 → [tool_1 execute] → r3* → [model_1 assign] → r4_1 → [human modify] → r4_2 → [human select] → r5*
import { api } from '../api.ts';
import type { AppState } from '../state.ts';
import { RELEVANCE, type Selection, type Source, type SourceLabel, type SourceLabels } from '../../shared/types.ts';
import { Status, useTask } from './common.tsx';

interface Props {
  state: AppState;
  patch: (p: Partial<AppState>) => void;
  onContinue: () => void;
}

export function SourcesView({ state, patch, onContinue }: Props) {
  const task = useTask();

  async function search() {
    const sources = await task.run('Searching sources (tool_1 execute)…', async () => {
      const { sources } = await api<{ sources: Source[] }>('search', { query: state.query, brief: state.brief });
      return sources;
    });
    if (!sources) return;
    patch({ sources, labels: {}, modelLabels: {}, checked: [] });
    if (!sources.length) return task.setError('No sources found. Try another query.');
    // [model_1 assign] follows the retrieval directly.
    const labels = await task.run('Labelling sources (model_1 assign)…', async () => {
      const { labels } = await api<{ labels: SourceLabels }>('labels', { sources, brief: state.brief });
      return labels;
    });
    if (labels) patch({ sources, labels, modelLabels: labels, checked: [] });
  }

  // [human modify]: r4_1 → r4_2
  function editLabel(id: string, change: Partial<SourceLabel>) {
    patch({ labels: { ...state.labels, [id]: { ...state.labels[id], ...change } } });
  }

  function toggle(id: string) {
    const checked = state.checked.includes(id) ? state.checked.filter((c) => c !== id) : [...state.checked, id];
    patch({ checked });
  }

  // [human select] → r5*
  function commitSelection() {
    const selections: Selection[] = state.sources
      .filter((s) => state.checked.includes(s.id) && state.labels[s.id])
      .map((s) => ({ sourceId: s.id, title: s.title, snippet: s.snippet, label: state.labels[s.id] }));
    patch({ selections });
    onContinue();
  }

  const labelled = Object.keys(state.labels).length > 0;
  const edited = (id: string) => JSON.stringify(state.labels[id]) !== JSON.stringify(state.modelLabels[id]);

  return (
    <div>
      <h2>1 · Sources</h2>
      <p className="hint">Describe your project, search for inspiration sources, check the labels the model assigns, and select the sources to build on.</p>
      <div className="form-grid">
        <label>
          Project brief <span className="tag">r2 instruction</span>
          <textarea
            rows={3}
            value={state.brief}
            placeholder="e.g. A campaign that gets students in our city to repair instead of replace their electronics."
            onChange={(e) => patch({ brief: e.target.value })}
          />
        </label>
        <label>
          Search query <span className="tag">r1 instruction</span>
          <div className="row">
            <input
              value={state.query}
              placeholder="e.g. repair culture"
              onChange={(e) => patch({ query: e.target.value })}
              onKeyDown={(e) => e.key === 'Enter' && state.query.trim() && !task.busy && search()}
            />
            <button className="primary" disabled={!state.query.trim() || !state.brief.trim() || !!task.busy} onClick={search}>
              Search
            </button>
          </div>
        </label>
      </div>
      <Status busy={task.busy} error={task.error} />

      {state.sources.length > 0 && (
        <>
          <table className="sources">
            <thead>
              <tr>
                <th />
                <th>Source <span className="tag">r3</span></th>
                <th>Theme <span className="tag">r4 label</span></th>
                <th>Keywords</th>
                <th>Relevance</th>
              </tr>
            </thead>
            <tbody>
              {state.sources.map((s) => {
                const l = state.labels[s.id];
                return (
                  <tr key={s.id} className={state.checked.includes(s.id) ? 'checked' : ''}>
                    <td>
                      <input type="checkbox" aria-label={`select ${s.title}`} checked={state.checked.includes(s.id)} disabled={!l} onChange={() => toggle(s.id)} />
                    </td>
                    <td className="src">
                      <a href={s.url} target="_blank" rel="noreferrer">{s.title}</a>
                      {s.origin === 'offline' && <span className="tag">offline</span>}
                      <p>{s.snippet}</p>
                    </td>
                    {l ? (
                      <>
                        <td>
                          <input value={l.theme} onChange={(e) => editLabel(s.id, { theme: e.target.value })} />
                          {edited(s.id) && <span className="tag edited">edited</span>}
                        </td>
                        <td>
                          <input
                            key={`${s.id}:${l.keywords.join('|')}`}
                            defaultValue={l.keywords.join(', ')}
                            title="comma-separated; applied when you leave the field"
                            onBlur={(e) => {
                              const keywords = e.target.value.split(',').map((k) => k.trim()).filter(Boolean);
                              if (keywords.length) editLabel(s.id, { keywords });
                            }}
                          />
                        </td>
                        <td>
                          <select value={l.relevance} onChange={(e) => editLabel(s.id, { relevance: e.target.value as SourceLabel['relevance'] })}>
                            {RELEVANCE.map((r) => (
                              <option key={r}>{r}</option>
                            ))}
                          </select>
                        </td>
                      </>
                    ) : (
                      <td colSpan={3} className="muted">{task.busy ? 'labelling…' : 'no label'}</td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="row end">
            <span className="muted">{state.checked.length} selected</span>
            <button className="primary" disabled={!labelled || state.checked.length === 0} onClick={commitSelection}>
              Use selected sources →
            </button>
          </div>
        </>
      )}
    </div>
  );
}
