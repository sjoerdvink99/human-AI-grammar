// P4.4 [human select]: object_frames_1 + object_regions_1 -> object_images_1
import { useAppState } from '../store';
import { captureCurrentFrame, framesForObject, regionFor, selectObjectImage } from '../review';
import { formatTime } from '../lib/transcript';
import { BoxOverlay } from './BoxOverlay';

export function ObjectImagesTask() {
  const s = useAppState();
  return (
    <div>
      <p className="muted">For each object, click the frame to take its image from. Boxes show where the detector found the object; dashed frames mean it was not found there.</p>
      {(s.objects_2 ?? []).map((o) => {
        const keys = framesForObject(o.id);
        const chosen = s.object_images_1[o.id];
        return (
          <div key={o.id} className="thumb-row">
            <div className="thumb-label">
              <strong>{o.name}</strong>
              {chosen ? <img className="crop-preview" src={chosen.dataUrl} alt={o.name} /> : <div className="crop-preview empty">no image</div>}
            </div>
            <div className="gallery">
              {keys.map((k) => {
                const f = s.frames[k];
                if (!f) return null;
                const box = regionFor(o.id, k);
                return (
                  <figure key={k} className={'frame' + (chosen?.frameKey === k ? ' selected' : '') + (box ? '' : ' notfound')} onClick={() => selectObjectImage(o.id, k)}>
                    <div className="boxed"><img src={f.dataUrl} alt="" />{box && <BoxOverlay box={box} />}</div>
                    <figcaption>{formatTime(f.time)}{box?.score != null ? ` · ${(box.score * 100).toFixed(0)}%` : box ? '' : ' · not found'}</figcaption>
                  </figure>
                );
              })}
              <button className="capture" onClick={async () => { const k = await captureCurrentFrame(o.id); if (k) await selectObjectImage(o.id, k); }}>+ use current<br />player frame</button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
