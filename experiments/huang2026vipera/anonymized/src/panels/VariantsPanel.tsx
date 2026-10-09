// P5 · model_4 generates prompt variants (r23); human selects one (r1_2), which generates a second
// image set (r4_2) that is compared with the first on every dimension.
import { useState } from 'react';
import { Status } from '../components/Status';
import { runP5Generate, runP5Variants } from '../pipelines';
import { useStore } from '../store';

export function VariantsPanel() {
  const variants = useStore((s) => s.promptVariants);
  const prompts = useStore((s) => s.prompts);
  const count = useStore((s) => s.imageCount);
  const busy = useStore((s) => s.busy.p5);
  const [chosen, setChosen] = useState<string | null>(null);
  const [draft, setDraft] = useState('');

  return (
    <div className="stack">
      <p className="muted small">
        Get rewritten prompts that test the patterns in set 1. Choosing one generates {count} more images and compares both sets
        on all dimensions. {prompts.length > 1 && 'This replaces the current set 2.'}
      </p>
      <button className={variants.length ? '' : 'primary'} disabled={!!busy} onClick={() => runP5Variants()}>
        {variants.length ? 'Suggest other variants' : 'Suggest prompt variants'}
      </button>
      {variants.length > 0 && (
        <ul className="choices">
          {variants.map((v) => (
            <li key={v}>
              <button
                className={v === chosen ? 'choice on' : 'choice'}
                onClick={() => {
                  setChosen(v);
                  setDraft(v);
                }}
              >
                {v}
              </button>
            </li>
          ))}
        </ul>
      )}
      {chosen && (
        <>
          <label className="field">
            <span>Selected prompt (you can adjust it)</span>
            <textarea rows={3} value={draft} onChange={(e) => setDraft(e.target.value)} />
          </label>
          <button className="primary" disabled={!!busy || !draft.trim()} onClick={() => runP5Generate(draft.trim())}>
            Generate &amp; compare
          </button>
        </>
      )}
      {prompts.length > 1 && (
        <p className="small">
          Current comparison: <em>“{prompts[0]}”</em> vs <em>“{prompts[1]}”</em>
        </p>
      )}
      <Status k="p5" />
    </div>
  );
}
