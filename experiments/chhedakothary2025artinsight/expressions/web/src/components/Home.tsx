import { useEffect, useState } from 'react';
import type { Artwork } from '../../../shared/types';
import { api } from '../api';

/** Process 1 inputs: (artwork_photo_1: artifact visual) + (artwork_prompt_1: instruction language). */
export function Home() {
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<Artwork[]>([]);

  useEffect(() => {
    api.list().then(setItems, () => {});
  }, []);

  useEffect(() => {
    if (!photo) return setPreview(null);
    const u = URL.createObjectURL(photo);
    setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [photo]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!photo) return;
    setBusy(true);
    setError(null);
    try {
      const a = await api.create(photo, prompt);
      location.hash = `#/artwork/${a.id}`;
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="home">
      <form className="card new-artwork" onSubmit={submit}>
        <h2>Describe an artwork</h2>
        <label
          className={`dropzone ${preview ? 'has-image' : ''}`}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files[0];
            if (f?.type.startsWith('image/')) setPhoto(f);
          }}
        >
          {preview ? <img src={preview} alt="Selected artwork preview" /> : <span>Drop a photo of the artwork here, or click to choose</span>}
          <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
        </label>
        <label className="field">
          <span>Instruction for the description</span>
          <textarea
            rows={3}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="e.g. For visitors who are blind; focus on texture and the figure in the foreground; warm tone."
          />
        </label>
        {error && <p className="error">{error}</p>}
        <button className="primary" disabled={!photo || busy}>
          {busy ? 'Uploading…' : 'Generate descriptions'}
        </button>
      </form>

      {items.length > 0 && (
        <section className="gallery">
          <h3>Previous artworks</h3>
          <div className="grid">
            {items.map((a) => (
              <a key={a.id} href={`#/artwork/${a.id}`} className="thumb">
                <img src={a.artwork_photo.url} alt="" />
                <span>{a.versions.at(-1)?.title ?? (a.busy ? 'Generating…' : 'Untitled')}</span>
              </a>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
