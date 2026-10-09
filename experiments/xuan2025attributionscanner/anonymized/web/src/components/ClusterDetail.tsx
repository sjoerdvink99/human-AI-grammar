// Process 3: images (r17) of the selected cluster with saliency overlays (r19).
import { useState } from 'react';
import type { ClusterImage } from '../api';

export function ClusterDetail({ images, cluster }: { images: ClusterImage[]; cluster: number }) {
  const [mode, setMode] = useState<'overlay' | 'image' | 'both'>('both');
  const wrong = images.filter((i) => !i.correct).length;
  return (
    <section>
      <header className="row">
        <h2>Cluster C{cluster} <small>{images.length} images · {wrong} misclassified</small></h2>
        <div className="seg" role="group" aria-label="View">
          {(['both', 'overlay', 'image'] as const).map((m) => (
            <button key={m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>
              {m === 'both' ? 'image + saliency' : m === 'overlay' ? 'saliency' : 'image'}
            </button>
          ))}
        </div>
      </header>
      <div className="gallery">
        {images.map((im) => (
          <figure key={im.id} className={im.correct ? '' : 'wrong'}>
            <div className="pair">
              {mode !== 'overlay' && <img src={im.url} alt={im.id} />}
              {mode !== 'image' && <img src={im.overlayUrl} alt={`saliency for ${im.id}`} />}
            </div>
            <figcaption>
              <span>{im.id}</span>
              <span>true <b>{im.label}</b></span>
              <span className={im.correct ? '' : 'err'}>pred <b>{im.prediction}</b> {Math.round(im.confidence * 100)}%</span>
            </figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}
