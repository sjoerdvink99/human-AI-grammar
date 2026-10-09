// The news (artifact multimodal): headline, insight as dek, and the ordered episodes with text, chart and clips.
import { useState } from 'react';
import type { AlignedClip, GameMetadata, News } from '../../../shared/types.ts';

export default function NewsView({ news, meta, selected, onSelect }: { news: News; meta: GameMetadata; selected: string | null; onSelect: (id: string) => void }) {
  const [clip, setClip] = useState<AlignedClip | null>(null);
  return (
    <article className="news">
      <div className="kicker">{meta.date} · {meta.arena}</div>
      <h1>{news.headline}</h1>
      <p className="dek">{news.dek}</p>
      {news.order.map((id, i) => {
        const ep = news.episodes[id];
        return (
          <section key={id} className={`episode ${selected === id ? 'selected' : ''}`} onClick={() => onSelect(id)}>
            <div className="ep-head"><span className="num">{i + 1}</span><h2>{ep.title}</h2><span className="muted small">{ep.outline.span}</span></div>
            <div className="ep-body">
              <div className="ep-text">
                <p>{ep.text}</p>
                <p className="fact small">📊 {ep.data_fact.caption}</p>
              </div>
              <figure className="ep-chart" dangerouslySetInnerHTML={{ __html: ep.chart }} />
            </div>
            {ep.clips.length > 0 && (
              <div className="clips">
                {ep.clips.map((c) => (
                  <button key={c.clipId} className="clip" onClick={(e) => { e.stopPropagation(); setClip(c); }} title={c.eventDescription}>
                    <img src={c.url} alt={c.caption} loading="lazy" />
                    <span className="play">▶</span>
                    <span className="clip-cap">Q{c.period} {c.clock} · {c.caption}</span>
                  </button>
                ))}
              </div>
            )}
          </section>
        );
      })}
      {clip && (
        <div className="lightbox" onClick={() => setClip(null)}>
          <figure onClick={(e) => e.stopPropagation()}>
            <img src={clip.url} alt={clip.caption} />
            <figcaption><b>Q{clip.period} {clip.clock}</b> — {clip.eventDescription}<br /><span className="muted small">Highlight frame aligned to play #{clip.eventId} by OCR of the on-screen game clock.</span></figcaption>
            <button onClick={() => setClip(null)}>Close</button>
          </figure>
        </div>
      )}
    </article>
  );
}
