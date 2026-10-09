// P1: (photo) → [human select] click → [model_1 extract] found_object + object_mask
import { useRef } from 'react';
import { Status, useBusy } from '../components/common';
import { selectAndExtract } from '../flow';
import { resetFrom, useStore } from '../store';
import { fileToPhoto } from '../tools/raster';

export function PhotoStage() {
  const { photo, click, objectMask, foundObject, set } = useStore();
  const busy = useBusy('segment');
  const imgRef = useRef<HTMLImageElement>(null);

  const onFile = async (f?: File) => {
    if (!f) return;
    const p = await fileToPhoto(f);
    set({ photo: p, click: undefined, objectMask: undefined, foundObject: undefined, ...resetFrom.object() });
  };

  const onClick = (e: React.MouseEvent<HTMLImageElement>) => {
    if (!photo || busy) return;
    const r = imgRef.current!.getBoundingClientRect();
    selectAndExtract({ x: ((e.clientX - r.left) / r.width) * photo.width, y: ((e.clientY - r.top) / r.height) * photo.height });
  };

  return (
    <section className="stage">
      <header>
        <h2>Photograph a found object</h2>
        <p className="hint">Upload or take a photo, then click the object you want to draw with.</p>
      </header>
      <div className="row">
        <label className="btn">
          {photo ? 'Replace photo' : 'Upload / take photo'}
          <input type="file" accept="image/*" capture="environment" hidden onChange={(e) => onFile(e.target.files?.[0])} />
        </label>
        <Status k="segment" />
      </div>
      {photo && (
        <div className="row top">
          <div className="photo-wrap">
            <img ref={imgRef} src={photo.dataUrl} onClick={onClick} className={busy ? 'busy' : ''} alt="photo" />
            <svg className="photo-overlay" viewBox={`0 0 ${photo.width} ${photo.height}`} preserveAspectRatio="none">
              {objectMask && <polygon points={objectMask.polygon.map((p) => `${p.x},${p.y}`).join(' ')} />}
              {click && <circle cx={click.x} cy={click.y} r={Math.max(6, photo.width / 90)} />}
            </svg>
          </div>
          {foundObject && (
            <div className="panel found">
              <h3>Found object</h3>
              <div className="checker"><img src={foundObject.dataUrl} alt={foundObject.label} /></div>
              <p><strong>{foundObject.label}</strong> — not right? Click again on the photo.</p>
              <button className="primary" onClick={() => set({ stage: 1 })}>Use this object →</button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
