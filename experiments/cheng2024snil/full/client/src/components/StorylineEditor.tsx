// Process 4 — Edit storyline. (episodes_1)* -> [human modify] -> (episodes_2)* -> [tool_5 compose] -> (reordered_news)
// Drag thumbnails to reorder, × to remove (goes to the shelf), + on a shelved episode to add it back.
import { useState } from 'react';
import type { StoryState } from '../../../shared/types.ts';
import { api } from '../api.ts';

interface Props { story: StoryState; onChange: (s: StoryState) => void; selected: string | null; onSelect: (id: string) => void; onHover: (id: string | null) => void }

export default function StorylineEditor({ story, onChange, selected, onSelect, onHover }: Props) {
  const { news } = story;
  const [drag, setDrag] = useState<string | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const shelf = Object.keys(news.episodes).filter((id) => !news.order.includes(id));

  const apply = async (episodes_2: string[]) => {
    setBusy(true); setError('');
    try { onChange(await api.order(news.storyId, episodes_2)); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };
  const drop = (idx: number) => {
    if (!drag) return;
    const without = news.order.filter((id) => id !== drag);
    const fromIdx = news.order.indexOf(drag);
    const target = fromIdx >= 0 && fromIdx < idx ? idx - 1 : idx;
    without.splice(target, 0, drag);
    setDrag(null); setDropAt(null);
    if (without.join() !== news.order.join()) apply(without);
  };

  return (
    <section className={`panel storyline ${busy ? 'busy' : ''}`}>
      <div className="panel-head">
        <h3>Storyline <span className="muted small">drag to reorder · × to remove · + to add back</span></h3>
        {busy && <span className="muted small">recomposing…</span>}
      </div>
      <div className="thumbs" onDragOver={(e) => e.preventDefault()}>
        {news.order.map((id, i) => {
          const ep = news.episodes[id];
          return (
            <div key={id} className="thumb-slot">
              <div className={`dropzone ${dropAt === i ? 'on' : ''}`} onDragOver={(e) => { e.preventDefault(); setDropAt(i); }} onDragLeave={() => setDropAt(null)} onDrop={() => drop(i)} />
              <div
                className={`thumb ${selected === id ? 'selected' : ''} ${drag === id ? 'dragging' : ''}`}
                draggable
                onDragStart={() => setDrag(id)}
                onDragEnd={() => { setDrag(null); setDropAt(null); }}
                onClick={() => onSelect(id)}
                onMouseEnter={() => onHover(id)}
                onMouseLeave={() => onHover(null)}
              >
                <div className="thumb-top"><span className="num">{i + 1}</span><span className="muted small">{ep.outline.span}</span>
                  <button className="x" title="Remove from story" disabled={news.order.length <= 1} onClick={(e) => { e.stopPropagation(); apply(news.order.filter((o) => o !== id)); }}>×</button>
                </div>
                <div className="mini" dangerouslySetInnerHTML={{ __html: ep.chart }} />
                <div className="thumb-title">{ep.title}</div>
              </div>
            </div>
          );
        })}
        <div className={`dropzone end ${dropAt === news.order.length ? 'on' : ''}`} onDragOver={(e) => { e.preventDefault(); setDropAt(news.order.length); }} onDragLeave={() => setDropAt(null)} onDrop={() => drop(news.order.length)} />
      </div>
      {shelf.length > 0 && (
        <div className="shelf">
          <span className="muted small">Removed:</span>
          {shelf.map((id) => (
            <span key={id} className="shelf-item" draggable onDragStart={() => setDrag(id)}>
              {news.episodes[id].title}
              <button title="Add back at the end" onClick={() => apply([...news.order, id])}>+</button>
            </span>
          ))}
        </div>
      )}
      {error && <p className="error small">{error}</p>}
    </section>
  );
}
