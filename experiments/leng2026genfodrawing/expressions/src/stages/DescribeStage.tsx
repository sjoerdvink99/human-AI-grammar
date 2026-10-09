// P1: [human specify] visual_settings → [model_2 generate]~ description_candidates → [model_3 translate] embeddings
//     → [tool_1 select] visual_descriptions → [model_2 extract] elements → [model_2 expand]~ suggested_elements
//     → [human select] description + chosen_elements
import { useState } from 'react';
import { EmbeddingScatter, Field, Segmented, Status, useBusy } from '../components/common';
import { generateDescriptions, generateLayout } from '../flow';
import { resetFrom, useStore } from '../store';
import type { Element, VisualSettings } from '../types';

export function DescribeStage() {
  const s = useStore();
  const { association, visualSettings: vs, descriptionCandidates, descriptionEmbeddings, visualDescriptions, elements, suggestedElements, description, chosenElements, set } = s;
  const busy = useBusy('descriptions');
  const [pick, setPick] = useState<number | null>(description ? visualDescriptions.indexOf(description) : null);
  const [picked, setPicked] = useState<Element[]>(chosenElements);
  const upd = (p: Partial<VisualSettings>) => set({ visualSettings: { ...vs, ...p } });
  if (!association) return null;

  const chosenIdx = visualDescriptions.map((d) => descriptionCandidates.indexOf(d));
  const toggle = (el: Element) => setPicked((p) => (p.some((x) => x.text === el.text) ? p.filter((x) => x.text !== el.text) : [...p, el]));
  const isOn = (t: string) => picked.some((x) => x.text === t);
  const committed = description !== undefined;

  const commit = () => {
    if (pick === null || picked.length === 0) return;
    set({ description: visualDescriptions[pick], chosenElements: picked, ...resetFrom.elements() });
  };

  return (
    <section className="stage">
      <header>
        <h2>Describe the drawing: {association.concept}</h2>
        <p className="hint">Choose a visual direction, then pick one description and the elements you want to draw.</p>
      </header>
      <form className="panel form inline" onSubmit={(e) => { e.preventDefault(); setPick(null); setPicked([]); generateDescriptions(); }}>
        <Field label="Tone"><Segmented value={vs.tone} options={['playful', 'poetic', 'surreal', 'dramatic'] as const} onChange={(tone) => upd({ tone })} /></Field>
        <Field label="Scene (optional)"><input value={vs.scene} placeholder="e.g. at the beach" onChange={(e) => upd({ scene: e.target.value })} /></Field>
        <Field label="Complexity"><Segmented value={vs.complexity} options={['minimal', 'moderate', 'rich'] as const} onChange={(complexity) => upd({ complexity })} /></Field>
        <Field label="Perspective"><Segmented value={vs.perspective} options={['any', 'front', 'side', 'top-down'] as const} onChange={(perspective) => upd({ perspective })} /></Field>
        <button className="primary" disabled={busy}>{visualDescriptions.length ? 'Regenerate' : 'Generate descriptions'}</button>
        <Status k="descriptions" />
      </form>

      {visualDescriptions.length > 0 && (
        <div className="row top">
          <div className="descs">
            {visualDescriptions.map((d, i) => (
              <div key={i} className={`card desc ${pick === i ? 'selected' : ''}`} onClick={() => setPick(i)}>
                <div className="desc-head"><input type="radio" checked={pick === i} readOnly /> <strong>Option {i + 1}</strong></div>
                <p>{d}</p>
                <div className="chips">
                  {(elements[i] ?? []).map((t) => (
                    <button key={t} type="button" className={`chip ${isOn(t) ? 'on' : ''}`} onClick={(e) => { e.stopPropagation(); toggle({ text: t, source: i }); }}>{t}</button>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <aside className="panel side">
            <h3>Diversity</h3>
            <p className="hint">{descriptionCandidates.length} candidates embedded; the {visualDescriptions.length} most different were kept (numbered).</p>
            <EmbeddingScatter vectors={descriptionEmbeddings} chosen={chosenIdx} labels={descriptionCandidates} />
            <h3>Suggested elements</h3>
            <div className="chips">
              {suggestedElements.map((t) => <button key={t} type="button" className={`chip sugg ${isOn(t) ? 'on' : ''}`} onClick={() => toggle({ text: t, source: 'suggested' })}>+ {t}</button>)}
              {!suggestedElements.length && busy && <span className="hint">…</span>}
            </div>
            <h3>Chosen ({picked.length})</h3>
            <div className="chips">{picked.map((e) => <span key={e.text} className="chip on">{e.text}</span>)}</div>
            <button className="primary" disabled={pick === null || picked.length === 0} onClick={commit}>Use this description</button>
          </aside>
        </div>
      )}

      {committed && (
        <div className="footer-bar">
          <span>Description and {chosenElements.length} elements chosen{chosenElements.length !== picked.length ? ' (refined)' : ''}.</span>
          <button className="primary" onClick={() => { set({ stage: 3 }); if (!s.layout) generateLayout(); }}>Lay out the drawing →</button>
        </div>
      )}
    </section>
  );
}
