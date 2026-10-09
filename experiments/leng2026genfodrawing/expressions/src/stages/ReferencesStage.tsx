// P1: (reference_images)* → [human select] reference_image → [model_5 translate] pencil_sketch → [tool_2 compose] drawing_reference
// P4: [human modify] layout/sketch/image_prompt → [model_4 generate]~ → [tool_1 select] → reference_images (new round; earlier rounds kept)
import { useState } from 'react';
import { Status, useBusy } from '../components/common';
import { LayoutSketchEditor } from '../components/LayoutSketchEditor';
import { generateReferences, makeDrawingReference } from '../flow';
import { objectBoxOf, useStore } from '../store';
import type { ImageCandidate, ReferenceRound } from '../types';
import { CANVAS } from '../types';

function Composite({ img, round }: { img: ImageCandidate; round: ReferenceRound }) {
  const fo = useStore((s) => s.foundObject);
  const box = objectBoxOf(round.layout);
  return (
    <svg viewBox={`0 0 ${CANVAS} ${CANVAS}`} className="composite">
      <image href={img.dataUrl} width={CANVAS} height={CANVAS} />
      {fo && box && <image href={fo.dataUrl} x={box.x} y={box.y} width={box.w} height={box.h} preserveAspectRatio="none" />}
    </svg>
  );
}

export function ReferencesStage() {
  const { rounds, activeRound, imagePrompt, referenceImage, set } = useStore();
  const busyImages = useBusy('images');
  const busyPencil = useBusy('pencil');
  const [revising, setRevising] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const round = rounds[activeRound];
  if (!round) return null;
  const kept = new Set(round.references.map((r) => r.id));

  return (
    <section className="stage">
      <header>
        <h2>Reference images</h2>
        <p className="hint">Pick the reference you like; it becomes a pencil sketch you can trace around your object.</p>
      </header>
      <div className="tabs">
        {rounds.map((r, i) => (
          <button key={r.round} className={i === activeRound ? 'on' : ''} onClick={() => set({ activeRound: i, referenceImage: undefined })}>Round {r.round}</button>
        ))}
      </div>
      <p className="prompt-text small">{round.imagePrompt}</p>
      <div className="gallery">
        {round.references.map((img) => (
          <button key={img.id} className={`card img ${referenceImage?.id === img.id ? 'selected' : ''}`} disabled={busyPencil} onClick={() => makeDrawingReference(img)}>
            <Composite img={img} round={round} />
            <span>Use this one</span>
          </button>
        ))}
      </div>
      <Status k="pencil" />
      <button className="link" onClick={() => setShowAll(!showAll)}>{showAll ? 'Hide' : 'Show'} all {round.candidates.length} generated candidates</button>
      {showAll && (
        <div className="gallery small">
          {round.candidates.map((img) => (
            <div key={img.id} className={`card img ${kept.has(img.id) ? '' : 'dim'}`} title={kept.has(img.id) ? 'kept' : 'filtered out as too similar or blank'}>
              <img src={img.dataUrl} alt="" />
            </div>
          ))}
        </div>
      )}

      <div className="panel">
        <div className="row">
          <h3>Revise & regenerate</h3>
          <button onClick={() => setRevising(!revising)}>{revising ? 'Close' : 'Edit layout, sketch or prompt'}</button>
        </div>
        {revising && (
          <div className="row top">
            <LayoutSketchEditor size={360} />
            <div className="form grow">
              <label className="field"><span>Image prompt</span>
                <textarea rows={8} value={imagePrompt ?? ''} onChange={(e) => set({ imagePrompt: e.target.value })} />
              </label>
              <button className="primary" disabled={busyImages || !imagePrompt?.trim()} onClick={() => generateReferences()}>Regenerate references</button>
              <Status k="images" />
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
