// Process 4 [human select]: image_tags_1 + voice_tags_1 + literature_labels_1 → attributes_1.
import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';

interface TagAgg {
  text: string;
  items: number;
  meanRating: number | null;
}
interface Sources {
  imageTags: TagAgg[];
  voiceTags: TagAgg[];
  literatureLabels: string[];
  attributes: string[];
  target: number;
}

export default function AttributeSelect() {
  const [src, setSrc] = useState<Sources | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<Sources>('/api/attributes/sources').then((s) => {
      setSrc(s);
      setSel(new Set(s.attributes));
    });
  }, []);

  const sets = useMemo(() => {
    if (!src) return null;
    return {
      image: new Set(src.imageTags.map((t) => t.text)),
      voice: new Set(src.voiceTags.map((t) => t.text)),
      lit: new Set(src.literatureLabels.map((l) => l.toLowerCase())),
    };
  }, [src]);

  if (!src || !sets) return <p className="muted">Loading…</p>;

  const toggle = (t: string) => {
    const s = new Set(sel);
    s.has(t) ? s.delete(t) : s.add(t);
    setSel(s);
    setSaved(null);
  };
  const overlapCount = (t: string) => [sets.image.has(t), sets.voice.has(t), sets.lit.has(t)].filter(Boolean).length;

  const save = async () => {
    try {
      const list = await api<string[]>('/api/attributes', { method: 'PUT', body: { attributes: [...sel] } });
      setSaved(`Saved ${list.length} attributes.`);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const Column = ({ title, items }: { title: string; items: { text: string; meta?: string }[] }) => (
    <div className="attr-col">
      <h3>
        {title} <span className="muted">({items.length})</span>
      </h3>
      <ul>
        {items.map((it) => (
          <li key={it.text} className={sel.has(it.text) ? 'on' : ''} onClick={() => toggle(it.text)}>
            <input type="checkbox" readOnly checked={sel.has(it.text)} />
            <span className="attr-text">{it.text}</span>
            {overlapCount(it.text) > 1 && <span className="badge" title="appears in more than one source">×{overlapCount(it.text)}</span>}
            {it.meta && <span className="muted small">{it.meta}</span>}
          </li>
        ))}
      </ul>
    </div>
  );

  return (
    <div>
      <div className="row-between">
        <p>
          Compare participant tags with attributes from the literature and choose the descriptors used in the rating studies.
          Badges mark words that occur in several sources.
        </p>
        <div className="sticky-count">
          <b className={sel.size === src.target ? 'ok' : ''}>
            {sel.size} / {src.target}
          </b>{' '}
          selected
          <button className="primary" disabled={sel.size === 0} onClick={save}>
            Save attributes
          </button>
        </div>
      </div>
      {saved && <p className="ok">{saved}</p>}
      {error && <p className="error">{error}</p>}
      <div className="attr-grid">
        <Column title="Robot image tags" items={src.imageTags.map((t) => ({ text: t.text, meta: `${t.items} robots${t.meanRating ? ` · ★${t.meanRating.toFixed(1)}` : ''}` }))} />
        <Column title="Robot voice tags" items={src.voiceTags.map((t) => ({ text: t.text, meta: `${t.items} voices${t.meanRating ? ` · ★${t.meanRating.toFixed(1)}` : ''}` }))} />
        <Column title="Literature labels" items={src.literatureLabels.map((l) => ({ text: l.toLowerCase() }))} />
      </div>
    </div>
  );
}
