// Process 6: r11 → [human specify] r15_1 → [model_3 generate]~ r16_1 → [tool_3 compose] r17_1
// Process 7: r14 → [human specify] r15_2 → [model_3 generate]~ r16_2 → [tool_3 compose] r17_2
// Process 8: r14 → [human specify] r18 → [model_1 generate]~ r19 → [human specify] r20 → [tool_3 compose] r17_3
import { api } from '../api.ts';
import { currentOf, type AppState, type VisualSlot } from '../state.ts';
import { COPY_FORMATS, LAYOUTS, VISUAL_STYLES, type CopyFormat, type Layout, type VisualStyle } from '../../shared/types.ts';
import { Choice, Panel, Status, SvgView, useTask } from './common.tsx';

interface Props {
  state: AppState;
  patch: (p: Partial<AppState>) => void;
  onBoard: () => void;
}

function IllustrationPanel({
  title,
  tag,
  subject,
  slot,
  slotId,
  onChange,
}: {
  title: string;
  tag: string;
  subject: { title: string; subtitle: string; text: string } | null;
  slot: VisualSlot;
  slotId: string;
  onChange: (s: VisualSlot) => void;
}) {
  const task = useTask();

  async function generate(style: VisualStyle) {
    if (!subject) return;
    const ill = await task.run('Drawing illustration (model_3 generate)…', () =>
      api<{ svg: string }>('illustration', { subject: { title: subject.title, text: subject.text }, style }),
    );
    if (!ill) return;
    onChange({ style, illustration: ill.svg, composed: undefined });
    const card = await task.run('Composing card (tool_3 compose)…', () =>
      api<{ svg: string }>('compose/card', { illustration: ill.svg, title: subject.title, subtitle: subject.subtitle, slot: slotId }),
    );
    if (card) onChange({ style, illustration: ill.svg, composed: card.svg });
  }

  return (
    <Panel title={title} tag={tag}>
      {!subject ? (
        <p className="muted">Nothing to visualize yet.</p>
      ) : (
        <>
          <p className="small">
            <strong>{subject.title}</strong>
          </p>
          <label className="small">Illustration style <span className="tag">r15</span></label>
          <Choice options={VISUAL_STYLES} value={slot.style} onChange={(s) => onChange({ ...slot, style: s })} disabled={!!task.busy} />
          <div className="row">
            <button className="primary" disabled={!slot.style || !!task.busy} onClick={() => slot.style && generate(slot.style)}>
              {slot.illustration ? 'Regenerate' : 'Generate illustration'}
            </button>
          </div>
          <Status busy={task.busy} error={task.error} />
          {slot.illustration && (
            <div className="visual-pair">
              <figure>
                <SvgView svg={slot.illustration} alt="illustration" />
                <figcaption>Illustration <span className="tag">r16</span></figcaption>
              </figure>
              {slot.composed && (
                <figure>
                  <SvgView svg={slot.composed} alt="composed card" />
                  <figcaption>Composed card <span className="tag">{slotId}</span></figcaption>
                </figure>
              )}
            </div>
          )}
        </>
      )}
    </Panel>
  );
}

export function VisualizeView({ state, patch, onBoard }: Props) {
  const idea = currentOf(state.idea);
  const concept = currentOf(state.concept);
  const copyTask = useTask();

  async function generateCopy(format: CopyFormat) {
    if (!concept) return;
    patch({ copyFormat: format });
    const out = await copyTask.run('Writing copy (model_1 generate)…', () => api<{ text: string }>('copy', { concept, format }));
    if (out) {
      patch({ copyFormat: format, copy: out.text, copyVisual: undefined });
      if (state.layout) compose(out.text, state.layout);
    }
  }

  async function compose(text: string, layout: Layout) {
    patch({ layout });
    const out = await copyTask.run('Laying out copy (tool_3 compose)…', () => api<{ svg: string }>('compose/copy', { text, layout }));
    if (out) patch({ layout, copyVisual: out.svg });
  }

  const visuals = [state.ideaVisual.composed, state.conceptVisual.composed, state.copyVisual].filter(Boolean).length;

  return (
    <div>
      <h2>4 · Visualize</h2>
      <p className="hint">Make up to three visuals: an illustrated card for the chosen idea, one for the concept, and a copy card for the concept.</p>
      <div className="three">
        <IllustrationPanel
          title="Idea card"
          tag="r11 → r17_1"
          subject={idea ? { title: idea.title, subtitle: idea.summary, text: idea.summary } : null}
          slot={state.ideaVisual}
          slotId="r17_1"
          onChange={(ideaVisual) => patch({ ideaVisual })}
        />
        <IllustrationPanel
          title="Concept card"
          tag="r14 → r17_2"
          subject={concept ? { title: concept.title, subtitle: concept.tagline, text: `${concept.tagline}. ${concept.description}` } : null}
          slot={state.conceptVisual}
          slotId="r17_2"
          onChange={(conceptVisual) => patch({ conceptVisual })}
        />
        <Panel title="Copy card" tag="r14 → r17_3">
          {!concept ? (
            <p className="muted">Create a concept in step 3 first.</p>
          ) : (
            <>
              <p className="small">
                <strong>{concept.title}</strong>
              </p>
              <label className="small">Copy format <span className="tag">r18</span></label>
              <Choice options={COPY_FORMATS} value={state.copyFormat} onChange={generateCopy} disabled={!!copyTask.busy} />
              {state.copy && (
                <>
                  <blockquote className="copy">
                    {state.copy} <span className="tag">r19</span>
                  </blockquote>
                  <div className="row">
                    <button disabled={!!copyTask.busy} onClick={() => state.copyFormat && generateCopy(state.copyFormat)}>Regenerate copy</button>
                  </div>
                  <label className="small">Layout <span className="tag">r20</span></label>
                  <Choice options={LAYOUTS} value={state.layout} onChange={(l) => compose(state.copy!, l)} disabled={!!copyTask.busy} />
                </>
              )}
              <Status busy={copyTask.busy} error={copyTask.error} />
              {state.copyVisual && (
                <figure>
                  <SvgView svg={state.copyVisual} alt="copy card" />
                  <figcaption>Composed copy card <span className="tag">r17_3</span></figcaption>
                </figure>
              )}
            </>
          )}
        </Panel>
      </div>
      <div className="row end">
        <button className="primary" disabled={visuals === 0} onClick={onBoard}>Build the board →</button>
      </div>
    </div>
  );
}
