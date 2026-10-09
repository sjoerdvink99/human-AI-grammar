import { useState } from 'react';
import { OFBS_FIELDS, type OFBS } from '../../shared/types.ts';

export const FIELD_HINTS: Record<keyof OFBS, string> = {
  object: 'What is it?',
  function: 'What is it for?',
  behavior: 'How does it act or work?',
  structure: 'What parts and materials, arranged how?',
};

/** Four-field entry for standalone_human_idea and derived_human_idea ([human generate]). */
export function IdeaForm({ onSubmit, submitLabel, initial }: {
  onSubmit: (idea: OFBS) => void;
  submitLabel: string;
  initial?: Partial<OFBS>;
}) {
  const [v, setV] = useState<OFBS>({ object: '', function: '', behavior: '', structure: '', ...initial });
  const complete = OFBS_FIELDS.every((f) => v[f].trim());
  return (
    <form
      className="idea-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (complete) onSubmit(v);
      }}
    >
      {OFBS_FIELDS.map((f, i) => (
        <label key={f}>
          <span className={`field-tag f-${f}`}>{f}</span>
          <textarea
            autoFocus={i === 0}
            rows={2}
            placeholder={FIELD_HINTS[f]}
            value={v[f]}
            onChange={(e) => setV({ ...v, [f]: e.target.value })}
          />
        </label>
      ))}
      <button type="submit" className="primary" disabled={!complete}>{submitLabel}</button>
    </form>
  );
}
