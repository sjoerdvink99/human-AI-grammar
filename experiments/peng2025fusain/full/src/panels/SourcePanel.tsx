/** Process 1 — source panel: image_query_1 -> [tool_3 match] -> source_images_1*, or upload. */
import { useState } from 'react';
import type { Pen, Region, SourceImage } from '../types';
import { readFileAsDataUrl } from '../canvas/images';
import { uid } from '../tools/extract';
import { SourceViewer } from '../components/SourceViewer';

interface Props {
  pen: Pen;
  onRegion: (img: HTMLImageElement, region: Region) => void;
}

export function SourcePanel({ pen, onRegion }: Props) {
  const [imageQuery, setImageQuery] = useState('');
  const [sourceImages, setSourceImages] = useState<SourceImage[]>([]);
  const [active, setActive] = useState<SourceImage | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const search = async () => {
    if (!imageQuery.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const r = await fetch(`/api/search?q=${encodeURIComponent(imageQuery.trim())}`);
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || 'Search failed');
      const uploaded = sourceImages.filter((s) => s.id.startsWith('upload-'));
      setSourceImages([...uploaded, ...j.results]);
      if (j.results.length === 0) setError('No images found.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const upload = async (files: FileList | null) => {
    if (!files) return;
    const added: SourceImage[] = [];
    for (const f of Array.from(files)) {
      if (!f.type.startsWith('image/')) continue;
      const url = await readFileAsDataUrl(f);
      added.push({ id: `upload-${uid()}`, title: f.name, thumb: url, full: url, credit: 'uploaded' });
    }
    setSourceImages((s) => [...added, ...s]);
    if (added[0]) setActive(added[0]);
  };

  return (
    <aside className="panel source-panel">
      <h2>Inspiration</h2>
      <form
        className="search-row"
        onSubmit={(e) => {
          e.preventDefault();
          search();
        }}
      >
        <input value={imageQuery} placeholder="Search images, e.g. 'rattan chair'" onChange={(e) => setImageQuery(e.target.value)} />
        <button type="submit" disabled={loading}>{loading ? '…' : 'Search'}</button>
      </form>
      <label className="upload">
        or upload from your collection
        <input type="file" accept="image/*" multiple onChange={(e) => upload(e.target.files)} />
      </label>
      {error && <div className="error">{error}</div>}
      {active && <SourceViewer source={active} pen={pen} onRegion={onRegion} />}
      <div className="thumb-grid">
        {sourceImages.map((s) => (
          <button key={s.id} className={`thumb ${active?.id === s.id ? 'active' : ''}`} title={s.title} onClick={() => setActive(s)}>
            <img
              src={s.thumb}
              alt={s.title}
              loading="lazy"
              onError={() => setSourceImages((all) => all.filter((x) => x.id !== s.id))}
            />
          </button>
        ))}
      </div>
    </aside>
  );
}
