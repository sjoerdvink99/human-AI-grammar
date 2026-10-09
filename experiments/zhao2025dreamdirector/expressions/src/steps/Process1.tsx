import { post } from '../api';
import { EmotionPicker, ErrorNote, GenButton, Step, useAsync } from '../components';
import { clearAfter } from '../session';
import type { Session } from '../types';

export interface StageProps {
  s: Session;
  update: (patch: Partial<Session>) => void;
}

/** Process 1 — from the nightmare to a mapped dream scene. */
export default function Process1({ s, update }: StageProps) {
  const scene = useAsync();

  /** [model_1 modify]~ then [model_1 extract] */
  const makeScene = () =>
    scene.run(async () => {
      const { dreamScene } = await post<{ dreamScene: string }>('/api/dream-scene', { nightmareText: s.nightmareText });
      update({ ...clearAfter('nightmareText'), dreamScene });
      const { dreamElements } = await post<{ dreamElements: string[] }>('/api/dream-elements', { dreamScene });
      update({ dreamElements });
    });

  const toggleElement = (el: string) =>
    update({
      ...clearAfter('wakingTriggers'),
      selectedElements: s.selectedElements.includes(el)
        ? s.selectedElements.filter((x) => x !== el)
        : [...s.selectedElements, el],
    });

  return (
    <>
      <Step who="dreamer" op="nightmare_text" title="Tell the nightmare" done={!!s.dreamScene}>
        <textarea
          rows={6}
          value={s.nightmareText}
          placeholder="Describe the nightmare in your own words: where you were, who was there, what happened, how it ended…"
          onChange={(e) => update({ nightmareText: e.target.value })}
        />
        <div className="row">
          <GenButton
            busy={scene.busy}
            disabled={s.nightmareText.trim().length < 20}
            onClick={makeScene}
            label="Turn into a dream scene"
            regenerate={!!s.dreamScene}
          />
          {s.nightmareText.trim().length < 20 && <span className="hint">Write at least a few sentences.</span>}
        </div>
        <ErrorNote error={scene.error} />
      </Step>

      {s.dreamScene && (
        <Step who="model_1" op="modify ~" title="Dream scene" done>
          <div className="two-col">
            <div>
              <div className="caption">Original account</div>
              <p className="prose muted">{s.nightmareText}</p>
            </div>
            <div>
              <div className="caption">Dream scene</div>
              <p className="prose">{s.dreamScene}</p>
            </div>
          </div>
        </Step>
      )}

      {s.dreamScene && (
        <Step who="dreamer" op="select" title="Which parts of the dream are hardest?" done={s.selectedElements.length > 0}>
          {!s.dreamElements ? (
            <p className="hint">Extracting dream elements…</p>
          ) : (
            <>
              <p className="hint">Dream elements found by the AI (extract). Tap the ones that feel most distressing.</p>
              <div className="chips">
                {s.dreamElements.map((el) => (
                  <button
                    key={el}
                    className={`chip ${s.selectedElements.includes(el) ? 'on' : ''}`}
                    aria-pressed={s.selectedElements.includes(el)}
                    onClick={() => toggleElement(el)}
                  >
                    {el}
                  </button>
                ))}
              </div>
            </>
          )}
        </Step>
      )}

      {s.selectedElements.length > 0 && (
        <Step who="dreamer" op="select" title="How did the dream make you feel?" done={s.initialEmotions.length > 0}>
          <EmotionPicker value={s.initialEmotions} onChange={(initialEmotions) => update({ initialEmotions })} />
        </Step>
      )}

      {s.initialEmotions.length > 0 && (
        <Step who="guide" op="specify" title="Associations" done={!!s.associations.trim()}>
          <p className="hint">What do the selected elements ({s.selectedElements.join(', ')}) bring to mind in the dreamer's life?</p>
          <textarea rows={3} value={s.associations} onChange={(e) => update({ associations: e.target.value })} />
        </Step>
      )}

      {!!s.associations.trim() && (
        <Step who="guide" op="specify" title="Waking triggers" done={!!s.wakingTriggers.trim()}>
          <p className="hint">Which daytime situations seem to set off the nightmare? (Write "none known" if unclear.)</p>
          <textarea rows={3} value={s.wakingTriggers} onChange={(e) => update({ wakingTriggers: e.target.value })} />
        </Step>
      )}
    </>
  );
}
