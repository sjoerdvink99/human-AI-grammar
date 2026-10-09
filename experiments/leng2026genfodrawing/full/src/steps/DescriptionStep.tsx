// Process 1 steps 7–13: visual_settings → descriptions (generate~, embed, filter) → elements (extract)
// → suggested elements (expand~) → human select description + chosen_elements.
// Process 3: refine the chosen description (loop, every version kept).
import { useEffect, useState } from 'react';
import { downstreamOf, useStore, type DescriptionVersion } from '../state.ts';
import { post } from '../api.ts';
import { COMPOSITIONS, MOODS, type VisualDescription, type VisualSettings } from '../types.ts';
import { Busy, ErrorBox, Section, Toggle, useTask } from '../components/ui.tsx';

export function DescriptionStep({ next }: { next: () => void }) {
  const { s, patch } = useStore();
  const t = useTask();
  const [showDropped, setShowDropped] = useState(false);

  const generate = () =>
    t.run('Writing scene descriptions…', async () => {
      patch({ ...downstreamOf.association() });
      // [model_2 generate]~ → [model_3 translate] → [tool_1 select]
      const r1 = await post<{ description_candidates: string[]; dropped: { text: string; reason: string }[]; visual_descriptions: string[] }>(
        '/api/descriptions/generate',
        { found_object: s.found_object, association: s.association, visual_settings: s.visual_settings },
      );
      patch({
        description_candidates: r1.description_candidates,
        dropped_descriptions: r1.dropped,
        visual_descriptions: r1.visual_descriptions.map((text) => ({ text, elements: [], suggested: [] })),
      });
      t.setBusy('Extracting elements and suggesting more…');
      // [model_2 extract] → [model_2 expand]~
      const r2 = await post<{ visual_descriptions: VisualDescription[] }>('/api/descriptions/elements', {
        visual_descriptions: r1.visual_descriptions,
        association: s.association,
        visual_settings: s.visual_settings,
      });
      patch({ visual_descriptions: r2.visual_descriptions });
    });

  // [human select] description + chosen_elements
  const choose = (i: number) => {
    const d = s.visual_descriptions[i];
    if (s.description_index === i) return;
    patch({
      ...downstreamOf.description(),
      description_index: i,
      description: d.text,
      chosen_elements: [...d.elements],
      description_versions: [{ description: d.text, chosen_elements: [...d.elements], visual_settings: s.visual_settings, note: 'chosen' }],
    });
  };

  const toggleElement = (e: string) => {
    const has = s.chosen_elements.includes(e);
    const chosen_elements = has ? s.chosen_elements.filter((x) => x !== e) : [...s.chosen_elements, e];
    const versions = s.description_versions.slice();
    versions[versions.length - 1] = { ...versions[versions.length - 1], chosen_elements };
    patch({ chosen_elements, description_versions: versions, ...downstreamOf.description() });
  };

  return (
    <div className="step">
      <Section title={`Scene for: ${s.association?.subject} (object = ${s.association?.component})`}>
        <div className="row wrap">
          <div className="field">
            <label>Mood</label>
            <Toggle options={MOODS} value={s.visual_settings.mood} onChange={(mood) => patch({ visual_settings: { ...s.visual_settings, mood } })} />
          </div>
          <div className="field">
            <label>Composition</label>
            <Toggle
              options={COMPOSITIONS}
              value={s.visual_settings.composition}
              onChange={(composition) => patch({ visual_settings: { ...s.visual_settings, composition } })}
            />
          </div>
          <button className="primary" onClick={generate} disabled={!!t.busy}>
            {s.visual_descriptions.length ? 'Regenerate descriptions' : 'Generate descriptions'}
          </button>
        </div>
        <Busy label={t.busy} />
        <ErrorBox error={t.error} onRetry={generate} />
        {s.description_candidates.length > 0 && (
          <p className="muted small">
            {s.description_candidates.length} generated → {s.visual_descriptions.length} kept after similarity filtering.{' '}
            {s.dropped_descriptions.length > 0 && (
              <a href="#" onClick={(e) => (e.preventDefault(), setShowDropped(!showDropped))}>
                {showDropped ? 'hide' : 'show'} dropped
              </a>
            )}
          </p>
        )}
        {showDropped && (
          <ul className="dropped small">
            {s.dropped_descriptions.map((d, i) => (
              <li key={i}>
                <em>{d.reason}:</em> {d.text}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <div className="grid desc-cards">
        {s.visual_descriptions.map((d, i) => {
          const sel = s.description_index === i;
          return (
            <div key={i} className={`card desc ${sel ? 'selected' : ''}`} onClick={() => choose(i)}>
              <p>{sel && s.description ? s.description : d.text}</p>
              {!d.elements.length && <span className="muted small">extracting elements…</span>}
              <div className="chips">
                {(sel ? Array.from(new Set([...d.elements, ...s.chosen_elements])) : d.elements).map((e) => (
                  <button
                    key={e}
                    className={`chip ${!sel || s.chosen_elements.includes(e) ? 'on' : ''}`}
                    onClick={(ev) => {
                      if (!sel) return;
                      ev.stopPropagation();
                      toggleElement(e);
                    }}
                  >
                    {e}
                  </button>
                ))}
                {d.suggested
                  .filter((e) => !(sel && s.chosen_elements.includes(e)))
                  .map((e) => (
                    <button
                      key={`s-${e}`}
                      className="chip suggested"
                      title="suggested by the model"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        if (!sel) choose(i);
                        else toggleElement(e);
                      }}
                    >
                      + {e}
                    </button>
                  ))}
              </div>
            </div>
          );
        })}
      </div>

      {s.description && <RefinePanel />}

      <div className="row end">
        <button className="primary" disabled={!s.description || !s.chosen_elements.length} onClick={next}>
          Plan the layout →
        </button>
      </div>
    </div>
  );
}

/** Process 3: [human modify] chosen_elements + visual_settings → [model_2 modify]~ description; loops. */
function RefinePanel() {
  const { s, patch } = useStore();
  const t = useTask();
  const [elements, setElements] = useState<string[]>(s.chosen_elements);
  const [vs, setVs] = useState<VisualSettings>(s.visual_settings);
  const [newEl, setNewEl] = useState('');
  const [editing, setEditing] = useState<number | null>(null);

  useEffect(() => setElements(s.chosen_elements), [s.chosen_elements]);
  useEffect(() => setVs(s.visual_settings), [s.visual_settings]);

  const dirty =
    JSON.stringify(elements) !== JSON.stringify(s.chosen_elements) || JSON.stringify(vs) !== JSON.stringify(s.visual_settings);

  const refine = () =>
    t.run('Revising the description…', async () => {
      const r = await post<{ description: string }>('/api/description/refine', {
        description: s.description,
        previous_elements: s.chosen_elements,
        chosen_elements: elements,
        visual_settings: vs,
      });
      const v: DescriptionVersion = { description: r.description, chosen_elements: elements, visual_settings: vs, note: 'refined' };
      patch({
        ...downstreamOf.description(),
        description: r.description,
        chosen_elements: elements,
        visual_settings: vs,
        description_versions: [...s.description_versions, v],
      });
    });

  const revert = (v: DescriptionVersion) =>
    patch({
      ...downstreamOf.description(),
      description: v.description,
      chosen_elements: v.chosen_elements,
      visual_settings: v.visual_settings,
      description_versions: [...s.description_versions, { ...v, note: 'reverted' }],
    });

  return (
    <Section title="Refine the chosen description">
      <div className="two-col">
        <div>
          <div className="field">
            <label>Elements</label>
            <div className="chips">
              {elements.map((e, i) =>
                editing === i ? (
                  <input
                    key={i}
                    autoFocus
                    className="chip-input"
                    defaultValue={e}
                    onBlur={(ev) => {
                      const v = ev.target.value.trim();
                      setElements(v ? elements.map((x, j) => (j === i ? v : x)) : elements.filter((_, j) => j !== i));
                      setEditing(null);
                    }}
                    onKeyDown={(ev) => ev.key === 'Enter' && (ev.target as HTMLInputElement).blur()}
                  />
                ) : (
                  <span key={i} className="chip on editable">
                    <span onClick={() => setEditing(i)} title="click to edit">
                      {e}
                    </span>
                    <button className="x" onClick={() => setElements(elements.filter((_, j) => j !== i))}>
                      ×
                    </button>
                  </span>
                ),
              )}
              <form
                onSubmit={(ev) => {
                  ev.preventDefault();
                  const v = newEl.trim();
                  if (v && !elements.includes(v)) setElements([...elements, v]);
                  setNewEl('');
                }}
              >
                <input className="chip-input" placeholder="+ add element" value={newEl} onChange={(e) => setNewEl(e.target.value)} />
              </form>
            </div>
          </div>
          <div className="field">
            <label>Mood</label>
            <Toggle options={MOODS} value={vs.mood} onChange={(mood) => setVs({ ...vs, mood })} />
          </div>
          <div className="field">
            <label>Composition</label>
            <Toggle options={COMPOSITIONS} value={vs.composition} onChange={(composition) => setVs({ ...vs, composition })} />
          </div>
          <button className="primary" disabled={!dirty || !!t.busy || !elements.length} onClick={refine}>
            {s.description_versions.length > 1 ? 'Refine again' : 'Revise description'}
          </button>
          <Busy label={t.busy} />
          <ErrorBox error={t.error} onRetry={refine} />
        </div>
        <div>
          <label>Versions</label>
          <ol className="versions">
            {s.description_versions.map((v, i) => (
              <li key={i} className={v.description === s.description ? 'current' : ''}>
                <span className="small muted">
                  v{i + 1} · {v.note} · {v.visual_settings.mood}, {v.visual_settings.composition}
                </span>
                <p className="small">{v.description}</p>
                {v.description !== s.description && (
                  <button className="link" onClick={() => revert(v)}>
                    revert to this
                  </button>
                )}
              </li>
            ))}
          </ol>
        </div>
      </div>
    </Section>
  );
}
