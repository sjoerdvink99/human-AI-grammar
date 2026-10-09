import { useEffect, useState } from 'react';
import { api, svgUrl } from './api';
import type { SavedImage } from '../shared/types';

/** Saved images (saved_image_1 from process 5). */
export function Gallery({ version }: { version: number }) {
  const [items, setItems] = useState<SavedImage[] | null>(null);
  const [error, setError] = useState('');

  const load = () => api<SavedImage[]>('/api/gallery').then(setItems).catch((e) => setError(e.message));
  useEffect(() => { void load(); }, [version]);

  async function remove(id: string) {
    await api(`/api/gallery/${encodeURIComponent(id)}`, undefined, 'DELETE');
    void load();
  }

  function download(img: SavedImage) {
    const a = document.createElement('a');
    a.href = svgUrl(img.svg);
    a.download = `${img.title.replace(/[^\w-]+/g, '_') || 'diaolou'}.svg`;
    a.click();
  }

  return (
    <div className="panel gallery">
      <h2>Gallery</h2>
      {error && <div className="error">{error}</div>}
      {items?.length === 0 && <p className="muted">No saved images yet. Create a scene and save the images you like.</p>}
      <div className="gallery-grid">
        {items?.map((img) => (
          <figure key={img.id} className="gen-image">
            <img src={svgUrl(img.svg)} alt={img.title} />
            <figcaption>
              <b>{img.title}</b>
              <span>{img.caption}</span>
              <details><summary>Prompt</summary><p className="small">{img.prompt}</p></details>
              <span className="muted small">{new Date(img.savedAt).toLocaleString()}</span>
              <div className="row">
                <button className="ghost small-btn" onClick={() => download(img)}>Download SVG</button>
                <button className="ghost small-btn" onClick={() => remove(img.id)}>Remove</button>
              </div>
            </figcaption>
          </figure>
        ))}
      </div>
    </div>
  );
}
