// Process 1 steps 17–21: [human specify] style → [model_2 compose]~ image_prompt → [model_4 generate]~
// image_candidates → [tool_1 select] reference_images → [human select] reference_image.
// Process 4: modify layout / sketch / prompt and regenerate; every round is kept.
import { useStore, type GenerationRound } from '../state.ts';
import { post } from '../api.ts';
import { renderSketch, svgToDataUrl } from '../lib/canvas.ts';
import { STYLES } from '../types.ts';
import { ConditionsEditor } from '../components/ConditionsEditor.tsx';
import { Busy, ErrorBox, Section, Toggle, useTask } from '../components/ui.tsx';

export function GenerateStep({ next }: { next: () => void }) {
  const { s, patch } = useStore();
  const t = useTask();

  const sketch = () => renderSketch(s.found_object!, s.layout!, s.strokes);

  const compose = () =>
    t.run('Composing the image prompt…', async () => {
      const r = await post<{ image_prompt: string }>('/api/image-prompt', {
        found_object: s.found_object,
        sketch: await sketch(),
        description: s.description,
        chosen_elements: s.chosen_elements,
        layout: s.layout,
        style: s.style,
      });
      patch({ image_prompt: r.image_prompt });
      return r.image_prompt;
    });

  const generate = (promptOverride?: string) =>
    t.run(s.rounds.length ? 'Regenerating under the revised conditions…' : 'Generating reference images…', async () => {
      const image_prompt = promptOverride ?? s.image_prompt!;
      const r = await post<{ candidate_count: number; reference_images: string[]; dropped: { index: number; reasons: string[] }[] }>(
        '/api/images',
        { sketch: await sketch(), layout: s.layout, image_prompt, n: 4 },
      );
      const round = s.rounds.length + 1;
      const g: GenerationRound = {
        round,
        image_prompt,
        candidate_count: r.candidate_count,
        dropped: r.dropped,
        images: r.reference_images.map((svg, i) => ({ id: `r${round}-${i}`, svg, round, prompt: image_prompt })),
      };
      patch({ rounds: [...s.rounds, g], image_prompt_versions: [...s.image_prompt_versions, image_prompt] });
    });

  const composeAndGenerate = async () => {
    const p = await compose();
    if (p) await generate(p);
  };

  const hasRounds = s.rounds.length > 0;

  return (
    <div className="step">
      <div className="two-col">
        <div>
          <Section title="Style">
            <Toggle options={STYLES} value={s.style.style} onChange={(style) => patch({ style: { ...s.style, style } })} />
            <div className="field">
              <Toggle
                options={['simple', 'medium', 'detailed'] as const}
                value={s.style.detail}
                onChange={(detail) => patch({ style: { ...s.style, detail } })}
              />
            </div>
          </Section>
          <Section
            title="Image prompt"
            aside={
              <button onClick={compose} disabled={!!t.busy}>
                {s.image_prompt ? 'Recompose from style' : 'Compose'}
              </button>
            }
          >
            {s.image_prompt !== null ? (
              <textarea rows={5} value={s.image_prompt} onChange={(e) => patch({ image_prompt: e.target.value })} />
            ) : (
              <p className="muted small">The model writes a prompt from your description, elements, sketch and style. You can edit it.</p>
            )}
          </Section>
          {hasRounds && (
            <Section title="Adjust conditions">
              <p className="muted small">Move boxes, redraw parts of the sketch or edit the prompt above, then regenerate.</p>
              <ConditionsEditor compact />
            </Section>
          )}
          <div className="row">
            {s.image_prompt === null ? (
              <button className="primary" onClick={composeAndGenerate} disabled={!!t.busy}>
                Compose prompt & generate
              </button>
            ) : (
              <button className="primary" onClick={() => generate()} disabled={!!t.busy || !s.image_prompt?.trim()}>
                {hasRounds ? 'Regenerate with changes' : 'Generate references'}
              </button>
            )}
          </div>
          <Busy label={t.busy} />
          <ErrorBox error={t.error} />
        </div>

        <div>
          <Section title="Reference images">
            {!hasRounds && <p className="muted">Generated references appear here. Unsuitable results are filtered out automatically.</p>}
            {[...s.rounds].reverse().map((r) => (
              <div key={r.round} className="round">
                <div className="small muted">
                  Round {r.round} · {r.candidate_count} generated, {r.images.length} passed the filter
                  {r.dropped.length > 0 && (
                    <span title={r.dropped.map((d) => d.reasons.join(', ')).join('\n')}> · dropped: {r.dropped.map((d) => d.reasons[0]).join('; ')}</span>
                  )}
                </div>
                <div className="grid gallery">
                  {r.images.map((im) => (
                    <button
                      key={im.id}
                      className={`thumb ${s.reference_image_id === im.id ? 'selected' : ''}`}
                      onClick={() => patch({ reference_image_id: im.id, pencil_sketch: null, drawing_reference: null })}
                    >
                      <img src={svgToDataUrl(im.svg)} alt={`reference ${im.id}`} />
                    </button>
                  ))}
                  {!r.images.length && <p className="muted small">Nothing passed — adjust and regenerate.</p>}
                </div>
                {r.round > 1 && r.image_prompt !== s.rounds[r.round - 2].image_prompt && (
                  <details className="small">
                    <summary>prompt used</summary>
                    {r.image_prompt}
                  </details>
                )}
              </div>
            ))}
          </Section>
        </div>
      </div>
      <div className="row end">
        <button className="primary" disabled={!s.reference_image_id} onClick={next}>
          Make pencil sketch →
        </button>
      </div>
    </div>
  );
}
