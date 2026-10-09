// Collection of generated visual artifacts. Human review happens here before anything enters the scene.
import { useState } from 'react';
import { STUDIO_KINDS, generate, regenerators, useApp } from '../store';
import type { GalleryImage } from '../types';
import { svgToDataUrl } from '../tools/svgTools';
import { projectViaStrokes, type StrokeProjectionResult } from '../workflows';

export function Gallery() {
  const app = useApp();
  const [filter, setFilter] = useState('all');
  const [zoom, setZoom] = useState<GalleryImage | null>(null);
  const [p7, setP7] = useState<(StrokeProjectionResult & { img: GalleryImage }) | null>(null);
  const kinds = [...new Set(app.gallery.map((g) => g.kind))];
  const items = app.gallery.filter((g) => filter === 'all' || g.kind === filter);

  const projectOnPlane = (img: GalleryImage) => {
    if (!app.scene.canvases.length) return app.notify('Add a canvas first.');
    if (img.camera?.type === 'perspective') app.engine?.restore(img.camera);
    app.startPick({ kind: 'image', imageId: img.id });
  };

  const projectStrokes = (img: GalleryImage) =>
    app.runJob(`P7 project ${img.label} via sketch strokes`, async () => {
      const r = await projectViaStrokes(img, app.scene);
      app.updateScene((s) => ({ ...s, canvases: s.canvases.map((c) => (r.paints[c.id] ? { ...c, paint: r.paints[c.id] } : c)) }));
      setP7({ ...r, img });
      if (!r.matches.length) app.notify('No image segment matched a stroke group.');
    });

  return (
    <section className="gallery">
      <header className="row">
        <h3>Images</h3>
        <select value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="all">all ({app.gallery.length})</option>
          {kinds.map((k) => (
            <option key={k} value={k}>
              {k}
            </option>
          ))}
        </select>
      </header>
      {!items.length && <p className="muted">Generated images appear here for review. Nothing enters the scene until you project it.</p>}
      <div className="cards">
        {items.map((img) => {
          const regen = regenerators.get(img.id);
          return (
            <div key={img.id} className="card">
              <img className={img.kind === 'extracted_asset' || img.kind === 'image_layer' ? 'checker' : ''} src={svgToDataUrl(img.svg)} onClick={() => (STUDIO_KINDS.has(img.kind) ? app.openStudio(img.id) : setZoom(img))} />
              <div className="meta">
                <b>{img.label}</b> <span className="muted">· {img.op}</span>
                {img.prompt && <div className="prompt">{img.prompt}</div>}
                {img.parentId && <div className="muted">from {app.gallery.find((g) => g.id === img.parentId)?.label ?? 'deleted image'}</div>}
              </div>
              <div className="actions">
                {STUDIO_KINDS.has(img.kind) && (
                  <button onClick={() => app.openStudio(img.id)} title="Image Studio: segment, inpaint, outpaint, variation, style, sketch, contours, depth layers">
                    Studio
                  </button>
                )}
                {img.kind !== 'sky_texture' && img.kind !== 'depth_map' && (
                  <button onClick={() => projectOnPlane(img)} title="P6: project onto a 3D plane">
                    Project → plane
                  </button>
                )}
                {img.kind === 'sketch_image' && (
                  <button onClick={() => projectStrokes(img)} title="P7: project parts onto their original sketch canvases">
                    Project via strokes
                  </button>
                )}
                {regen && (
                  <button onClick={() => generate(app, `${regen.label} (regenerate)`, regen.run)} title="Run the same generation again">
                    ↻
                  </button>
                )}
                <a className="btn" download={`${img.label}.svg`} href={svgToDataUrl(img.svg)} title="Download SVG">
                  ⤓
                </a>
                <button onClick={() => app.removeImage(img.id)} title="Delete">
                  ✕
                </button>
              </div>
            </div>
          );
        })}
      </div>
      {zoom && (
        <div className="modal-back" onClick={() => setZoom(null)}>
          <div className="modal lightbox" onClick={(e) => e.stopPropagation()}>
            <header>
              <h2>
                {zoom.label} <small>{zoom.op}</small>
              </h2>
              <button onClick={() => setZoom(null)}>✕</button>
            </header>
            <img className="checker" src={svgToDataUrl(zoom.svg)} />
          </div>
        </div>
      )}
      {p7 && (
        <div className="modal-back" onClick={() => setP7(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <header>
              <h2>
                Projection via sketch strokes <small>{p7.img.label}</small>
              </h2>
              <button onClick={() => setP7(null)}>✕</button>
            </header>
            <div className="pair three">
              <figure>
                <img src={svgToDataUrl(p7.img.svg)} />
                <figcaption>sketch_image</figcaption>
              </figure>
              <figure>
                <img className="checker" src={p7.groupsPreview} />
                <figcaption>stroke_groups → stroke_masks</figcaption>
              </figure>
              <figure>
                <img className="checker" src={p7.segmentsPreview} />
                <figcaption>image_segments (model_3)</figcaption>
              </figure>
            </div>
            <h3>matched_segments</h3>
            <ul>
              {p7.matches.map((m) => (
                <li key={m.group}>
                  stroke group {m.group + 1} on {app.scene.canvases.find((c) => c.id === m.canvasId)?.name}: {m.labels.join(', ')}
                </li>
              ))}
              {!p7.matches.length && <li className="muted">none</li>}
            </ul>
            <p className="muted">Segments are projected onto the canvas that holds their stroke group. Use Undo to revert.</p>
          </div>
        </div>
      )}
    </section>
  );
}
