// images_1 / images_2 collections. Hosts P7 [human modify] on labels, P6 [human select] relabel_images, P8 bookmarks.
import { useApp } from '../store';
import { setLabel, toggleEvidence, toggleRelabelImage } from '../actions';
import type { GenImage, ImageSet } from '../../shared/types';
import { BookmarkButton, SvgImage } from './common';

export function Gallery() {
  const images = useApp((s) => s.project.images);
  const prompts = useApp((s) => s.project.sceneGraph?.prompts ?? s.project.prompts.map((t, i) => ({ set: (i ? 'images_2' : 'images_1') as ImageSet, text: t })));
  const pending = useApp((s) => s.ui.pendingImages);
  const sets: ImageSet[] = ['images_1', 'images_2'];
  const shown = sets.filter((s) => images.some((i) => i.set === s) || (pending[s] ?? 0) > 0);
  if (!shown.length) return <div className="empty">Enter a prompt and generate images to start an audit.</div>;
  return (
    <div className="gallery">
      {shown.map((set) => (
        <section key={set}>
          <h3>
            <span className={`dot ${set}`} /> {set === 'images_1' ? 'Audited prompt' : 'Comparison prompt'}:{' '}
            <q>{prompts.find((p) => p.set === set)?.text}</q>
          </h3>
          <div className="grid">
            {images.filter((i) => i.set === set).map((img) => <ImageCard key={img.id} img={img} />)}
            {Array.from({ length: Math.max(0, pending[set] ?? 0) }, (_, k) => (
              <div key={`p${k}`} className="card placeholder"><span className="spinner" /> drawing…</div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function ImageCard({ img }: { img: GenImage }) {
  const criteria = useApp((s) => s.project.criteria);
  const labels = useApp((s) => s.project.labels);
  const sampled = useApp((s) => s.project.sampledImageIds.includes(img.id));
  const bookmarked = useApp((s) => s.project.evidence.some((e) => e.kind === 'image' && e.refId === img.id));
  const relabelMode = useApp((s) => s.ui.relabelMode);
  const relabelSelected = useApp((s) => s.ui.relabelImageIds.includes(img.id));
  const highlighted = useApp((s) => s.ui.highlightImageIds.includes(img.id));
  const caption = `${img.id} — “${img.prompt}”`;
  return (
    <div
      className={`card ${relabelSelected ? 'selected' : ''} ${highlighted ? 'highlight' : ''} ${relabelMode ? 'selectable' : ''}`}
      onClick={() => relabelMode && toggleRelabelImage(img.id)}
    >
      <div className="card-top">
        <span className="img-id">{img.id}{sampled && <span className="badge" title="Sampled for scene-graph extraction">sampled</span>}</span>
        {relabelMode
          ? <input type="checkbox" checked={relabelSelected} readOnly aria-label="Select for relabelling" />
          : <BookmarkButton active={bookmarked} title="Bookmark as evidence" onClick={() => toggleEvidence({ kind: 'image', refId: img.id, caption, svg: img.svg })} />}
      </div>
      <SvgImage svg={img.svg} alt={caption} className="thumb" />
      <div className="chips">
        {criteria.map((c) => {
          const l = labels[c.id]?.[img.id];
          if (!l) return null;
          const stale = !c.options.includes(l.value);
          return (
            <label key={c.id} className={`chip ${l.by} ${stale ? 'stale' : ''}`} title={`${c.entity} · ${c.attribute} (${l.by === 'human' ? 'edited by you' : 'model label'})`} onClick={(e) => e.stopPropagation()}>
              <span className="chip-key">{c.attribute}</span>
              <select value={l.value} onChange={(e) => setLabel(c.id, img.id, e.target.value)} disabled={!!relabelMode}>
                {stale && <option value={l.value}>{l.value} (removed)</option>}
                {c.options.map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
            </label>
          );
        })}
      </div>
    </div>
  );
}
