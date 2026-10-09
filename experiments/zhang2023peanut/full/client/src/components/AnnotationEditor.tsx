import { useEffect, useState } from 'react';
import type { Box, FrameAnnotation } from '../../../shared/types';
import { SILENCE } from '../../../shared/types';
import type { ProjectState } from '../state';
import { FrameCanvas, SOURCE_COLORS } from './FrameCanvas';

/** Human modify (processes 5 and 6): edit the sound type or redraw the box of one frame's annotation. */
export function AnnotationEditor({ s, frameIndex, onClose }: { s: ProjectState; frameIndex: number; onClose: () => void }) {
  const frame = s.project.frames[frameIndex];
  const current = s.annotationByFrame.get(frameIndex);
  const [sound, setSound] = useState(current?.sound ?? '');
  const [box, setBox] = useState<Box | null>(current?.box ?? null);
  const [draw, setDraw] = useState(false);
  useEffect(() => {
    setSound(current?.sound ?? '');
    setBox(current?.box ?? null);
    setDraw(false);
  }, [frameIndex, current]);

  const valid = sound.trim() && (sound.trim() === SILENCE || box);
  async function save() {
    const ann: FrameAnnotation = {
      frameIndex, sound: sound.trim().toLowerCase(), box: sound.trim() === SILENCE ? null : box,
      objectType: current?.objectType, source: 'edited', confirmed: true,
    };
    await s.modifyFrameAnnotation(frameIndex, ann);
    onClose();
  }
  return (
    <div className="editor" data-testid="editor">
      <div className="card-title">
        Edit frame {frameIndex} {current && <span className="muted">(was {current.sound}, {current.source})</span>}
        <button className="link" onClick={onClose}>close ✕</button>
      </div>
      <FrameCanvas
        src={frame.url}
        boxes={box ? [{ id: 'e', box, label: sound, color: SOURCE_COLORS.edited }] : []}
        drawMode={draw}
        onDraw={(b) => { setBox(b); setDraw(false); }}
        maxHeight={360}
      />
      <div className="row">
        <input list="vocab-edit" value={sound} onChange={(e) => setSound(e.target.value)} placeholder="sound type" data-testid="edit-sound" />
        <datalist id="vocab-edit">{[...s.vocabulary, SILENCE].map((v) => <option key={v} value={v} />)}</datalist>
        <button className={draw ? 'on' : ''} onClick={() => setDraw((d) => !d)} data-testid="edit-draw">{draw ? 'Drag on the frame…' : 'Redraw box'}</button>
        <button className="primary" disabled={!valid || s.saving} onClick={save} data-testid="edit-save">Save correction</button>
        {current && <button onClick={() => s.modifyFrameAnnotation(frameIndex, null).then(onClose)}>Delete annotation</button>}
      </div>
    </div>
  );
}
