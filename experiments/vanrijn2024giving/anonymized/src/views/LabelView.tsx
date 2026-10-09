// Processes 2 (images) and 3 (sounds):
// targets -[human assign]-> r8_1 -[human evaluate]-> r9 -[human assign]-> r8_2 -[tool_2 modify]-> r8_1 (loop)
import { useMemo, useState } from 'react';
import type { LabelReview, LabelSet, Modality } from '../../shared/types.ts';
import { api } from '../api.ts';
import type { ViewProps } from '../App.tsx';
import { ChipsEditor, ErrorLine, Step, TargetHeader, soundPool, useAsync } from '../components.tsx';

const IDS = {
  image: { label: 'r8', review: 'r9' },
  sound: { label: 'r10', review: 'r11' },
};

export function LabelView({ db, setDb, modality }: ViewProps & { modality: Modality }) {
  const ids = IDS[modality];
  const targets = modality === 'image' ? db.items.map((i) => i.id) : soundPool(db).map((s) => s.id);
  const stored = db.labels[modality];
  const labelsFor = (sets: LabelSet[], id: string) => sets.find((s) => s.targetId === id)?.labels ?? [];

  // stage: assign (r8_1) -> review (r9) -> reassign (r8_2)
  const [stage, setStage] = useState<'assign' | 'review' | 'reassign'>(db.reviews[modality].length ? 'review' : 'assign');
  const [assigned, setAssigned] = useState<LabelSet[]>(() => targets.map((t) => ({ targetId: t, labels: labelsFor(stored, t) })));
  const [reviews, setReviews] = useState<LabelReview[]>(db.reviews[modality]);
  const [draft, setDraft] = useState<LabelSet[]>([]);
  const a = useAsync();

  const vocab = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of assigned) for (const l of s.labels) counts.set(l.toLowerCase().trim(), (counts.get(l.toLowerCase().trim()) ?? 0) + 1);
    return [...counts].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]));
  }, [assigned]);
  const suggestions = vocab.map(([l]) => l);

  const saveAssign = () =>
    a.run(async () => {
      const sets = await api.put<LabelSet[]>(`/api/labels/${modality}`, { sets: assigned });
      setDb((d) => ({ ...d, labels: { ...d.labels, [modality]: sets } }));
      setReviews(vocab.map(([label]) => reviews.find((r) => r.label === label) ?? { label, action: 'keep', renameTo: '', note: '' }));
      setStage('review');
    });

  const saveReview = () =>
    a.run(async () => {
      const r = await api.put<{ reviews: LabelReview[]; draft: LabelSet[] }>(`/api/reviews/${modality}`, { reviews });
      setDb((d) => ({ ...d, reviews: { ...d.reviews, [modality]: r.reviews } }));
      setDraft(targets.map((t) => ({ targetId: t, labels: labelsFor(r.draft, t) })));
      setStage('reassign');
    });

  const commit = () =>
    a.run(async () => {
      const sets = await api.post<LabelSet[]>(`/api/labels/${modality}/consolidate`, { sets: draft });
      setDb((d) => ({ ...d, labels: { ...d.labels, [modality]: sets }, reviews: { ...d.reviews, [modality]: [] } }));
      setAssigned(targets.map((t) => ({ targetId: t, labels: labelsFor(sets, t) })));
      setReviews([]);
      setStage('assign');
    });

  if (targets.length === 0)
    return <p className="muted">No {modality === 'image' ? 'images' : 'sounds'} yet. Create them in tab 1.</p>;

  const stepper = (
    <ol className="stepper">
      <li className={stage === 'assign' ? 'on' : ''}>Assign labels ({ids.label}_1)</li>
      <li className={stage === 'review' ? 'on' : ''}>Review labels ({ids.review}_1)</li>
      <li className={stage === 'reassign' ? 'on' : ''}>Reassign ({ids.label}_2) and commit</li>
    </ol>
  );

  return (
    <div>
      {stepper}
      {stage === 'assign' && (
        <Step id={`→ ${ids.label}_1`} actor="human assign" title={`Tag each ${modality} with free labels`}>
          <div className="label-grid">
            {assigned.map((s) => (
              <div key={s.targetId} className="label-row">
                <TargetHeader db={db} modality={modality} id={s.targetId} />
                <ChipsEditor
                  value={s.labels}
                  suggestions={suggestions}
                  onChange={(v) => setAssigned((as) => as.map((x) => (x.targetId === s.targetId ? { ...x, labels: v } : x)))}
                />
              </div>
            ))}
          </div>
          <div className="row">
            <button disabled={a.busy} onClick={saveAssign}>Save labels and review →</button>
          </div>
        </Step>
      )}

      {stage === 'review' && (
        <Step id={`→ ${ids.review}_1`} actor="human evaluate" title="Review every label used">
          {reviews.length === 0 ? (
            <p className="muted">No labels to review. Go back and assign some.</p>
          ) : (
            <table className="review">
              <thead>
                <tr><th>label</th><th>uses</th><th>verdict</th><th>rename to</th><th>note</th></tr>
              </thead>
              <tbody>
                {reviews.map((r, i) => {
                  const upd = (p: Partial<LabelReview>) => setReviews((rs) => rs.map((x, j) => (j === i ? { ...x, ...p } : x)));
                  return (
                    <tr key={r.label} className={r.action}>
                      <td><span className="chip">{r.label}</span></td>
                      <td>{vocab.find(([l]) => l === r.label)?.[1] ?? 0}</td>
                      <td>
                        {(['keep', 'rename', 'drop'] as const).map((act) => (
                          <button key={act} className={r.action === act ? 'on' : 'ghost'} onClick={() => upd({ action: act })}>{act}</button>
                        ))}
                      </td>
                      <td>
                        <input
                          disabled={r.action !== 'rename'}
                          value={r.renameTo}
                          list="rename-sugg"
                          onChange={(e) => upd({ renameTo: e.target.value })}
                        />
                      </td>
                      <td><input value={r.note} onChange={(e) => upd({ note: e.target.value })} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          <datalist id="rename-sugg">{suggestions.map((s) => <option key={s} value={s} />)}</datalist>
          <div className="row">
            <button className="ghost" onClick={() => setStage('assign')}>← Back to labels</button>
            <button disabled={a.busy} onClick={saveReview}>Apply review →</button>
          </div>
        </Step>
      )}

      {stage === 'reassign' && (
        <>
          <Step id={`${ids.review}_1 → ${ids.label}_2`} actor="human assign" title="Check and adjust the revised labels">
            <div className="label-grid">
              {draft.map((s) => {
                const before = new Set(labelsFor(assigned, s.targetId).map((l) => l.toLowerCase()));
                return (
                  <div key={s.targetId} className="label-row">
                    <TargetHeader db={db} modality={modality} id={s.targetId} />
                    <ChipsEditor
                      value={s.labels}
                      suggestions={suggestions}
                      highlight={(l) => (before.has(l.toLowerCase()) ? undefined : 'new')}
                      onChange={(v) => setDraft((ds) => ds.map((x) => (x.targetId === s.targetId ? { ...x, labels: v } : x)))}
                    />
                  </div>
                );
              })}
            </div>
          </Step>
          <Step id={`${ids.label}_2 → ${ids.label}_1`} actor="tool_2 modify" title="Normalise, de-duplicate and commit">
            <div className="row">
              <button className="ghost" onClick={() => setStage('review')}>← Back to review</button>
              <button disabled={a.busy} onClick={commit}>Commit labels (starts a new round)</button>
            </div>
          </Step>
        </>
      )}
      <ErrorLine error={a.error} />
    </div>
  );
}
