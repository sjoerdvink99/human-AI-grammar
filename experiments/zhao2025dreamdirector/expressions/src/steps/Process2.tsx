import { post } from '../api';
import { ErrorNote, GenButton, Step, Svg, useAsync } from '../components';
import { clearAfter } from '../session';
import type { DreamImage, Suggestion } from '../types';
import type { StageProps } from './Process1';

/** Process 2 — rescripting the dream and illustrating the new ending. */
export default function Process2({ s, update }: StageProps) {
  const sugg = useAsync();
  const ending = useAsync();

  /** [model_1 generate]~ positive_suggestions_1* */
  const suggest = () =>
    sugg.run(async () => {
      const { positiveSuggestions } = await post<{ positiveSuggestions: Suggestion[] }>('/api/positive-suggestions', {
        dreamScene: s.dreamScene,
        selectedElements: s.selectedElements,
        initialEmotions: s.initialEmotions,
        associations: s.associations,
        wakingTriggers: s.wakingTriggers,
      });
      update({ ...clearAfter('wakingTriggers'), positiveSuggestions });
    });

  const chosen = (s.positiveSuggestions ?? []).filter((x) => s.selectedChanges.includes(x.id));

  /** [model_1 generate]~ reprocessed_ending_1 -> [model_1 expand]~ image_prompt_1 -> [model_2 generate]~ dream_images_1* */
  const rescript = () =>
    ending.run(async () => {
      update(clearAfter('reprocessInstruction'));
      const { reprocessedEnding } = await post<{ reprocessedEnding: string }>('/api/reprocessed-ending', {
        dreamScene: s.dreamScene,
        initialEmotions: s.initialEmotions,
        selectedChanges: chosen.map(({ element, change }) => ({ element, change })),
        reprocessInstruction: s.reprocessInstruction,
      });
      update({ reprocessedEnding });
      const { imagePrompt } = await post<{ imagePrompt: string }>('/api/image-prompt', {
        dreamScene: s.dreamScene,
        initialEmotions: s.initialEmotions,
        reprocessInstruction: s.reprocessInstruction,
        reprocessedEnding,
      });
      update({ imagePrompts: [imagePrompt] });
      const { dreamImages } = await post<{ dreamImages: DreamImage[] }>('/api/dream-images', { imagePrompt, round: 1 });
      update({ dreamImages });
    });

  const toggle = (id: string) =>
    update({
      ...clearAfter('reprocessInstruction'),
      selectedChanges: s.selectedChanges.includes(id) ? s.selectedChanges.filter((x) => x !== id) : [...s.selectedChanges, id],
    });

  const firstRound = s.dreamImages.filter((im) => im.round === 1);

  return (
    <>
      <Step who="model_1" op="generate ~" title="Ideas for changing the dream" done={!!s.positiveSuggestions}>
        <GenButton busy={sugg.busy} onClick={suggest} label="Suggest positive changes" regenerate={!!s.positiveSuggestions} />
        <ErrorNote error={sugg.error} />
      </Step>

      {s.positiveSuggestions && (
        <Step who="dreamer" op="select" title="Choose the changes you like" done={s.selectedChanges.length > 0}>
          <div className="cards">
            {s.positiveSuggestions.map((x) => {
              const on = s.selectedChanges.includes(x.id);
              return (
                <button key={x.id} className={`card ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => toggle(x.id)}>
                  <span className="card-tag">{x.element}</span>
                  <span>{x.change}</span>
                  <span className="tick">{on ? '✓' : '+'}</span>
                </button>
              );
            })}
          </div>
        </Step>
      )}

      {s.selectedChanges.length > 0 && (
        <Step who="guide" op="specify" title="Instruction for the new ending" done={!!s.reprocessInstruction.trim()}>
          <ul className="small-list">
            {chosen.map((c) => (
              <li key={c.id}>
                <b>{c.element}:</b> {c.change}
              </li>
            ))}
          </ul>
          <textarea
            rows={3}
            value={s.reprocessInstruction}
            placeholder="e.g. Let the dreamer face the figure calmly and have a friend appear; end at home, warm and safe."
            onChange={(e) => update({ reprocessInstruction: e.target.value })}
          />
          <GenButton
            busy={ending.busy}
            disabled={!s.reprocessInstruction.trim()}
            onClick={rescript}
            label="Write the new ending and illustrate it"
            regenerate={!!s.reprocessedEnding}
          />
          <ErrorNote error={ending.error} />
        </Step>
      )}

      {s.reprocessedEnding && (
        <Step who="model_1" op="generate ~" title="Reprocessed ending" done>
          <p className="prose">{s.reprocessedEnding}</p>
        </Step>
      )}
      {s.imagePrompts[0] && (
        <Step who="model_1" op="expand ~" title="Illustration prompt" done>
          <p className="prose muted">{s.imagePrompts[0]}</p>
        </Step>
      )}
      {(s.imagePrompts[0] || ending.busy) && (
        <Step who="model_2" op="generate ~" title="Dream illustrations" done={firstRound.length > 0}>
          {firstRound.length ? (
            <div className="gallery">
              {firstRound.map((im) => (
                <Svg key={im.id} svg={im.svg} />
              ))}
            </div>
          ) : (
            <p className="hint">{ending.busy ? 'Drawing… (this can take a minute or two)' : 'No images yet.'}</p>
          )}
        </Step>
      )}
    </>
  );
}
