// P1: [human specify] style → [model_2 compose]~ image_prompt → [model_4 generate]~ image_candidates → [tool_1 select]
import { Field, Segmented, Status, useBusy } from '../components/common';
import { Surface } from '../components/Surface';
import { composePrompt, generateReferences } from '../flow';
import { useStore } from '../store';
import type { Style } from '../types';

const MEDIA = ['flat vector illustration', 'children’s book', 'ink cartoon', 'watercolour look', 'paper cut-out'];

export function StyleStage() {
  const { foundObject, layout, sketch, style, imagePrompt, set } = useStore();
  const busyPrompt = useBusy('prompt');
  const busyImages = useBusy('images');
  const upd = (p: Partial<Style>) => set({ style: { ...style, ...p }, imagePrompt: undefined });
  if (!layout) return null;

  return (
    <section className="stage">
      <header>
        <h2>Style and image prompt</h2>
        <p className="hint">Pick a style; the system writes an image prompt from your description, elements, layout and sketch.</p>
      </header>
      <div className="row top">
        <Surface mode="view" size={300} foundObject={foundObject} layout={layout} strokes={sketch.strokes} />
        <form className="panel form" onSubmit={(e) => { e.preventDefault(); composePrompt(); }}>
          <Field label="Medium">
            <select value={MEDIA.includes(style.medium) ? style.medium : ''} onChange={(e) => upd({ medium: e.target.value })}>
              {MEDIA.map((m) => <option key={m}>{m}</option>)}
            </select>
          </Field>
          <Field label="Palette"><input value={style.palette} onChange={(e) => upd({ palette: e.target.value })} /></Field>
          <Field label="Line weight"><Segmented value={style.lineWeight} options={['fine', 'medium', 'bold'] as const} onChange={(lineWeight) => upd({ lineWeight })} /></Field>
          <Field label="Notes"><input value={style.notes} placeholder="anything else" onChange={(e) => upd({ notes: e.target.value })} /></Field>
          <button className={imagePrompt ? '' : 'primary'} disabled={busyPrompt}>{imagePrompt ? 'Recompose prompt' : 'Compose image prompt'}</button>
          <Status k="prompt" />
        </form>
      </div>
      {imagePrompt && (
        <div className="panel">
          <h3>Image prompt</h3>
          <p className="prompt-text">{imagePrompt}</p>
          <div className="row">
            <button className="primary" disabled={busyImages} onClick={async () => { await generateReferences(); if (useStore.getState().rounds.length) set({ stage: 5 }); }}>Generate reference images →</button>
            <Status k="images" />
          </div>
        </div>
      )}
    </section>
  );
}
