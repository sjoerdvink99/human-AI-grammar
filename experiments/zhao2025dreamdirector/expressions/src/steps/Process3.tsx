import { useState } from 'react';
import { post } from '../api';
import { ErrorNote, GenButton, Step, Svg, useAsync } from '../components';
import type { DreamImage } from '../types';
import type { StageProps } from './Process1';

/**
 * Process 3 — refinement loop:
 * image_prompt_n + dream_images* -> [human_1 specify] image_feedback -> [model_1 modify]~ image_prompt_n+1
 * -> [model_2 generate]~ dream_images* (back to the starting state). Every round is kept.
 */
export default function Process3({ s, update }: StageProps) {
  const [draft, setDraft] = useState('');
  const loop = useAsync();
  const rounds = s.imagePrompts.length;
  const currentPrompt = s.imagePrompts[rounds - 1];

  const refine = () =>
    loop.run(async () => {
      const feedback = draft.trim();
      const current = s.dreamImages.filter((im) => im.round === rounds);
      update({ imageFeedback: [...s.imageFeedback.slice(0, rounds - 1), feedback] });
      const { imagePrompt } = await post<{ imagePrompt: string }>('/api/image-prompt/modify', {
        imagePrompt: currentPrompt,
        imageFeedback: feedback,
        imageCount: current.length,
      });
      const next = rounds + 1;
      const { dreamImages } = await post<{ dreamImages: DreamImage[] }>('/api/dream-images', { imagePrompt, round: next });
      update({
        imagePrompts: [...s.imagePrompts, imagePrompt],
        dreamImages: [...s.dreamImages, ...dreamImages],
      });
      setDraft('');
    });

  return (
    <>
      <Step who="guide" op="specify" title={`Feedback on round ${rounds} images`}>
        <div className="gallery">
          {s.dreamImages
            .filter((im) => im.round === rounds)
            .map((im) => (
              <Svg key={im.id} svg={im.svg} />
            ))}
        </div>
        <details>
          <summary>Current illustration prompt (version {rounds})</summary>
          <p className="prose muted">{currentPrompt}</p>
        </details>
        <textarea
          rows={2}
          value={draft}
          placeholder="What should change? e.g. make the figure smaller and friendlier, warmer colours, add a lit window"
          onChange={(e) => setDraft(e.target.value)}
        />
        <div className="row">
          <GenButton busy={loop.busy} disabled={!draft.trim()} onClick={refine} label="Refine images again" />
          <span className="hint">Or continue below if the dreamer is happy with an image.</span>
        </div>
        <ErrorNote error={loop.error} />
      </Step>

      {rounds > 1 && (
        <details className="history">
          <summary>Earlier rounds ({rounds - 1})</summary>
          {Array.from({ length: rounds - 1 }, (_, k) => k + 1).map((r) => (
            <div key={r} className="round">
              <div className="caption">
                Round {r} · prompt v{r}
                {s.imageFeedback[r - 1] && <> · feedback: “{s.imageFeedback[r - 1]}”</>}
              </div>
              <div className="gallery small">
                {s.dreamImages
                  .filter((im) => im.round === r)
                  .map((im) => (
                    <Svg key={im.id} svg={im.svg} />
                  ))}
              </div>
            </div>
          ))}
        </details>
      )}
    </>
  );
}
