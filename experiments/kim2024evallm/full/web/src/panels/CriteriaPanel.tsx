import { useEffect, useRef, useState } from 'react';
import type { Criterion, RevisionSuggestion } from '../../../shared/types';
import { DICTIONARY_CRITERIA } from '../../../shared/dictionary';
import { useApp } from '../App';
import { api } from '../api';
import { Spinner } from '../components/common';
import { applyRevisions, newCriterionId } from '../../../shared/revisions';

const AUTO_REVIEW_IDLE_MS = 6000;

export function CriteriaPanel() {
  const { editable, update, flush, setError } = useApp();
  const criteria = editable.criteria;
  const [dictOpen, setDictOpen] = useState(false);
  const [suggestions, setSuggestions] = useState<RevisionSuggestion[]>([]);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [reviewing, setReviewing] = useState(false);
  const [autoReview, setAutoReview] = useState(true);
  const [editTick, setEditTick] = useState(0);
  const reviewedTick = useRef(0);

  // Process 5: human specify
  const edit = (next: Criterion[]) => {
    update({ criteria: next });
    setEditTick((t) => t + 1);
  };
  const patch = (id: string, p: Partial<Criterion>) => edit(criteria.map((c) => (c.id === id ? { ...c, ...p } : c)));

  // Process 7: tool_1 compose + model_2 generate~ (server)
  const review = async (tick = editTick) => {
    if (!criteria.some((c) => c.name.trim() && c.description.trim())) return;
    reviewedTick.current = tick;
    setReviewing(true);
    try {
      await flush();
      const { suggestions } = await api.reviewCriteria();
      setSuggestions(suggestions);
      setChosen(new Set());
    } catch (e) {
      setError(`Criteria review failed: ${(e as Error).message}`);
    } finally {
      setReviewing(false);
    }
  };

  // "…or pauses editing": review automatically after a period of inactivity following an edit.
  useEffect(() => {
    if (!autoReview || editTick === 0 || editTick === reviewedTick.current) return;
    const t = window.setTimeout(() => {
      const complete = criteria.every((c) => c.name.trim() && c.description.trim());
      if (complete && !reviewing) void review(editTick);
    }, AUTO_REVIEW_IDLE_MS);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editTick, autoReview]);

  const live = suggestions.filter((s) => s.targetIds.every((id) => criteria.some((c) => c.id === id)));
  const nameOf = (id: string) => criteria.find((c) => c.id === id)?.name ?? id;

  return (
    <section className="card">
      <div className="row-between">
        <h3>Criteria</h3>
        <span className="small muted">{criteria.length}</span>
      </div>
      {criteria.map((c) => (
        <div className="criterion" key={c.id}>
          <div className="row">
            <input className="crit-name" placeholder="Name" value={c.name} onChange={(e) => patch(c.id, { name: e.target.value })} />
            <button className="ghost small" title="Remove" onClick={() => edit(criteria.filter((x) => x.id !== c.id))}>
              ✕
            </button>
          </div>
          <textarea
            rows={2}
            placeholder="Describe the quality an output should have…"
            value={c.description}
            onChange={(e) => patch(c.id, { description: e.target.value })}
          />
        </div>
      ))}
      <div className="row wrap">
        <button className="secondary" onClick={() => edit([...criteria, { id: newCriterionId(), name: '', description: '' }])}>
          + Add criterion
        </button>
        <button className="secondary" onClick={() => setDictOpen(true)}>
          From dictionary…
        </button>
      </div>

      <div className="review-box">
        <div className="row-between">
          <button disabled={reviewing || !criteria.length} onClick={() => void review()}>
            {reviewing ? (
              <>
                <Spinner /> Reviewing…
              </>
            ) : (
              'Review criteria'
            )}
          </button>
          <label className="small">
            <input type="checkbox" checked={autoReview} onChange={(e) => setAutoReview(e.target.checked)} /> auto-review when I pause
          </label>
        </div>
        {!reviewing && reviewedTick.current > 0 && live.length === 0 && suggestions.length === 0 && (
          <p className="small muted">No suggestions — the criteria look clear, distinct and focused.</p>
        )}
        {live.length > 0 && (
          <>
            <ul className="suggestions">
              {live.map((s) => (
                <li key={s.id} className={chosen.has(s.id) ? 'checked' : ''}>
                  <label>
                    <input
                      type="checkbox"
                      checked={chosen.has(s.id)}
                      onChange={() => {
                        const n = new Set(chosen);
                        if (n.has(s.id)) n.delete(s.id);
                        else n.add(s.id);
                        setChosen(n);
                      }}
                    />
                    <span className={`kind kind-${s.kind}`}>{s.kind}</span> {s.targetIds.map(nameOf).join(' + ')}
                  </label>
                  <div className="small muted">{s.reason}</div>
                  <ul className="proposed">
                    {s.proposed.map((p, i) => (
                      <li key={i}>
                        <b>{p.name}</b>: {p.description}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
            <button
              disabled={!chosen.size}
              onClick={() => {
                const selectedRevisions = live.filter((s) => chosen.has(s.id));
                update({ criteria: applyRevisions(criteria, selectedRevisions) });
                setSuggestions(suggestions.filter((s) => !chosen.has(s.id)));
                setChosen(new Set());
              }}
            >
              Apply {chosen.size || ''} selected
            </button>
          </>
        )}
      </div>

      {dictOpen && (
        <DictionaryPicker
          onClose={() => setDictOpen(false)}
          onAdd={(added) => {
            edit([...criteria, ...added]);
            setDictOpen(false);
          }}
        />
      )}
    </section>
  );
}

/** Process 6: select from the dictionary, then adapt descriptions to the task. */
function DictionaryPicker({ onClose, onAdd }: { onClose: () => void; onAdd: (c: Criterion[]) => void }) {
  const { editable } = useApp();
  const [selected, setSelected] = useState<Criterion[]>([]);
  const [stage, setStage] = useState<'select' | 'adapt'>('select');
  const isSel = (id: string) => selected.some((c) => c.id === id);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="row-between">
          <h3>{stage === 'select' ? 'Criteria dictionary' : 'Adapt selected criteria to your task'}</h3>
          <button className="ghost" onClick={onClose}>
            ✕
          </button>
        </div>
        {editable.task && (
          <p className="small task-hint">
            <b>Task:</b> {editable.task}
          </p>
        )}
        {stage === 'select' ? (
          <ul className="dict-list">
            {DICTIONARY_CRITERIA.map((d) => (
              <li
                key={d.id}
                className={isSel(d.id) ? 'checked' : ''}
                onClick={() => setSelected(isSel(d.id) ? selected.filter((c) => c.id !== d.id) : [...selected, { id: d.id, name: d.name, description: d.description }])}
              >
                <input type="checkbox" readOnly checked={isSel(d.id)} />
                <div>
                  <b>{d.name}</b> <span className="small muted">· {d.source}</span>
                  <div className="small">{d.description}</div>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <div className="adapt-list">
            {selected.map((c) => (
              <div key={c.id} className="criterion">
                <input value={c.name} onChange={(e) => setSelected(selected.map((x) => (x.id === c.id ? { ...x, name: e.target.value } : x)))} />
                <textarea
                  rows={3}
                  value={c.description}
                  onChange={(e) => setSelected(selected.map((x) => (x.id === c.id ? { ...x, description: e.target.value } : x)))}
                />
              </div>
            ))}
          </div>
        )}
        <div className="row-end">
          {stage === 'select' ? (
            <button disabled={!selected.length} onClick={() => setStage('adapt')}>
              Adapt {selected.length} selected →
            </button>
          ) : (
            <>
              <button className="secondary" onClick={() => setStage('select')}>
                ← Back
              </button>
              <button
                onClick={() =>
                  onAdd(selected.map((c) => ({ ...c, id: `crit-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}` })))
                }
              >
                Add to criteria
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
