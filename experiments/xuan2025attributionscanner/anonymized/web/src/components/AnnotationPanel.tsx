// Process 4: [human assign] annotations (r20), shown with their scores (r21, tool_6 evaluate);
// [human modify] edits or deletes them, returning to the annotation state.
import { useEffect, useState } from 'react';
import type { Annotation, AnnotationScore } from '../api';

const VERDICTS: { v: Annotation['verdict']; label: string }[] = [
  { v: 'spurious', label: 'Spurious cue' },
  { v: 'genuine-error', label: 'Genuine error' },
  { v: 'correct', label: 'Behaves correctly' },
  { v: 'unclear', label: 'Unclear' },
];

const empty = (cluster: number): Partial<Annotation> => ({ cluster, name: '', verdict: 'spurious', concepts: [], note: '' });

export function AnnotationPanel({
  cluster,
  concepts,
  annotations,
  scores,
  onSave,
  onDelete,
}: {
  cluster: number;
  concepts: string[];
  annotations: Annotation[];
  scores: AnnotationScore[];
  onSave: (a: Partial<Annotation>) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState<Partial<Annotation>>(empty(cluster));
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setDraft(empty(cluster)), [cluster]);

  const mine = annotations.filter((a) => a.cluster === cluster);
  const toggle = (c: string) =>
    setDraft((d) => ({ ...d, concepts: d.concepts?.includes(c) ? d.concepts.filter((x) => x !== c) : [...(d.concepts ?? []), c] }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await onSave(draft);
      setDraft(empty(cluster));
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <section className="annotate">
      <h3>Annotations for C{cluster}</h3>
      {mine.length === 0 && <p className="muted">No annotation yet.</p>}
      {mine.map((a) => {
        const s = scores.find((x) => x.annotationId === a.id);
        return (
          <div key={a.id} className={`ann v-${a.verdict}`}>
            <div className="row">
              <b>{a.name}</b>
              <span className={`chip v-${a.verdict}`}>{VERDICTS.find((v) => v.v === a.verdict)?.label}</span>
              <span className="spacer" />
              <button onClick={() => setDraft(a)}>Edit</button>
              <button onClick={() => onDelete(a.id)}>Delete</button>
            </div>
            {a.concepts.length > 0 && <div className="muted">concepts: {a.concepts.join(', ')}</div>}
            {a.note && <div>{a.note}</div>}
            {s && (
              <div className="scores" title="tool_6 evaluate">
                <Score label="accuracy vs. overall" value={s.accuracyGap} signed />
                <Score label="feature share of concepts" value={s.conceptReliance} />
                <Score label="saliency on concepts" value={s.saliencyShare} />
              </div>
            )}
          </div>
        );
      })}

      <form onSubmit={submit}>
        <h4>{draft.id ? 'Edit annotation' : 'New annotation'}</h4>
        <input placeholder="Name, e.g. “circles on green background”" value={draft.name ?? ''} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        <div className="seg">
          {VERDICTS.map((v) => (
            <button type="button" key={v.v} className={draft.verdict === v.v ? 'on' : ''} onClick={() => setDraft({ ...draft, verdict: v.v })}>
              {v.label}
            </button>
          ))}
        </div>
        <div className="concepts">
          <span className="muted">Concept(s) the model relies on:</span>
          {concepts.map((c) => (
            <label key={c} className={draft.concepts?.includes(c) ? 'on' : ''}>
              <input type="checkbox" checked={draft.concepts?.includes(c) ?? false} onChange={() => toggle(c)} />
              {c}
            </label>
          ))}
        </div>
        <textarea placeholder="Note (optional)" value={draft.note ?? ''} onChange={(e) => setDraft({ ...draft, note: e.target.value })} />
        {error && <div className="error">{error}</div>}
        <div className="row">
          <button type="submit" className="primary">{draft.id ? 'Save changes' : 'Add annotation'}</button>
          {draft.id && <button type="button" onClick={() => setDraft(empty(cluster))}>Cancel</button>}
        </div>
      </form>
    </section>
  );
}

function Score({ label, value, signed }: { label: string; value: number; signed?: boolean }) {
  const v = Math.round(value * 100);
  return (
    <span className="score">
      <span className="muted">{label}</span>
      <b className={signed && v < 0 ? 'err' : ''}>{signed && v > 0 ? '+' : ''}{v}%</b>
    </span>
  );
}
