// P2 text → image, P3 canvas → image, P4 full view → image, P5 with background reference, P16 semantic painting.
import { useMemo, useState } from 'react';
import { generate, useApp } from '../store';
import type { CameraSnapshot } from '../types';
import {
  generateFromRender,
  generateFromText,
  generateWithReference,
  renderCanvas,
  strokesPathFor,
  synthesizeSemantic,
  type Render,
} from '../workflows';
import { SemanticPainter } from './SemanticPainter';

export function GeneratePanel() {
  return (
    <div className="stack">
      <TextSection />
      <CanvasSection />
      <ViewSection />
      <ReferenceSection />
      <SemanticSection />
    </div>
  );
}

function TextSection() {
    const app = useApp();
    const [prompt, setPrompt] = useState('');
    return (
      <section>
        <h3>From text <small>P2 · [model_1 generate]~</small></h3>
        <textarea rows={3} placeholder="e.g. a moonlit Venetian canal with arched bridges, painted backdrop" value={prompt} onChange={(e) => setPrompt(e.target.value)} />
        <button className="primary" disabled={!prompt.trim()} onClick={() => generate(app, `P2 text → image: “${prompt.slice(0, 40)}”`, async () => [await generateFromText(prompt)])}>
          Generate text_image
        </button>
      </section>
    );
  }

function CanvasSection() {
    const app = useApp();
    const canvasId = app.selectedCanvas;
    const canvas = app.scene.canvases.find((c) => c.id === canvasId);
    const [prompt, setPrompt] = useState('');
    // [tool translate]: canvas_render follows the selected canvas and its strokes
    const render = useMemo(() => (canvas && canvas.strokes.length ? renderCanvas(canvas) : null), [canvas]);
    return (
      <section>
        <h3>From current canvas <small>P3 · [human select] → [tool translate] → [human specify] → [model_2 generate]~</small></h3>
        <select value={canvasId ?? ''} onChange={(e) => app.setSelectedCanvas(e.target.value || null)}>
          <option value="">— select a canvas (or click one in the viewport) —</option>
          {app.scene.canvases.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} ({c.strokes.length} strokes)
            </option>
          ))}
        </select>
        {render ? <img className="preview" src={render.dataUrl} title="canvas_render" /> : canvas && <div className="muted">This canvas has no strokes yet.</div>}
        <textarea rows={2} placeholder="canvas_prompt — what the sketch depicts" value={prompt} onChange={(e) => setPrompt(e.target.value)} />
        <button
          className="primary"
          disabled={!render || !prompt.trim()}
          onClick={() => generate(app, `P3 canvas → image: “${prompt.slice(0, 40)}”`, async () => [await generateFromRender('sketch_image', render!, prompt, [canvas!.id])])}
        >
          Generate sketch_image
        </button>
      </section>
    );
  }

function ViewSection() {
    const app = useApp();
    const [view, setView] = useState<{ camera: CameraSnapshot; render: Render } | null>(null);
    const [prompt, setPrompt] = useState('');
    const capture = () => {
      const e = app.engine!;
      const r = e.renderImage({ maxWidth: 1024 });
      setView({ camera: r.camera, render: { ...r, strokes: strokesPathFor(app.scene, null, r.camera, r.width, r.height) } });
    };
    return (
      <section>
        <h3>From full-screen view <small>P4 · [human select] → [tool translate] → [human specify] → [model_2 generate]~</small></h3>
        <p className="muted">Navigate to a viewpoint, then capture it.</p>
        <div className="row wrap">
          <button onClick={capture}>📷 Capture current view</button>
          {view && <button onClick={() => app.engine?.restore(view.camera)}>Go to captured view</button>}
        </div>
        {view && (
          <>
            <div className="record">
              camera_view: pos [{view.camera.position.map((v) => v.toFixed(1)).join(', ')}] · fov {view.camera.fov.toFixed(0)}° · aspect {view.camera.aspect.toFixed(2)}
            </div>
            <img className="preview" src={view.render.dataUrl} title="view_render" />
          </>
        )}
        <textarea rows={2} placeholder="view_prompt — describe the scene to render" value={prompt} onChange={(e) => setPrompt(e.target.value)} />
        <button
          className="primary"
          disabled={!view || !prompt.trim()}
          onClick={() =>
            generate(app, `P4 view → image: “${prompt.slice(0, 40)}”`, async () => [
              await generateFromRender('view_image', view!.render, prompt, app.scene.canvases.map((c) => c.id)),
            ])
          }
        >
          Generate view_image
        </button>
      </section>
    );
  }

function ReferenceSection() {
    const app = useApp();
    const [overlayId, setOverlayId] = useState<string | null>(null);
    const [renders, setRenders] = useState<{ overlay: Render; background: Render } | null>(null);
    const [prompt, setPrompt] = useState('');
    const overlay = app.scene.canvases.find((c) => c.id === overlayId);
    const start = () => {
      const c = app.addCanvas('front', { width: 4, height: 3, name: 'Overlay sketch' });
      setOverlayId(c.id);
      setRenders(null);
      app.setMode('draw');
    };
    const renderBoth = () => {
      const e = app.engine!;
      const o = e.renderImage({ only: [overlayId!], white: true });
      const b = e.renderImage({ exclude: [overlayId!] });
      setRenders({
        overlay: { ...o, strokes: strokesPathFor(app.scene, [overlayId!], o.camera, o.width, o.height) },
        background: { ...b, strokes: '' },
      });
    };
    return (
      <section>
        <h3>With background reference <small>P5 · [human generate] → [tool translate] → [human specify] → [model_2 generate]~</small></h3>
        <button onClick={start}>+ New overlay canvas & draw</button>
        {overlay && (
          <>
            <div className="muted">Drawing on “{overlay.name}” ({overlay.strokes.length} strokes). Keep this viewpoint.</div>
            <button disabled={!overlay.strokes.length} onClick={renderBoth}>
              Render overlay + background
            </button>
          </>
        )}
        {renders && (
          <div className="pair">
            <figure>
              <img className="preview" src={renders.overlay.dataUrl} />
              <figcaption>overlay_render</figcaption>
            </figure>
            <figure>
              <img className="preview" src={renders.background.dataUrl} />
              <figcaption>background_render</figcaption>
            </figure>
          </div>
        )}
        <textarea rows={2} placeholder="reference_prompt — what the new sketch shows" value={prompt} onChange={(e) => setPrompt(e.target.value)} />
        <button
          className="primary"
          disabled={!renders || !prompt.trim()}
          onClick={() =>
            generate(app, `P5 sketch + background → image: “${prompt.slice(0, 40)}”`, async () => [
              await generateWithReference(renders!.overlay, renders!.background, prompt, overlayId!),
            ])
          }
        >
          Generate referenced_image
        </button>
      </section>
    );
  }

function SemanticSection() {
    const app = useApp();
    const [open, setOpen] = useState(false);
    return (
      <section>
        <h3>From semantic painting <small>P16 · [human generate] → [model_6 generate]~</small></h3>
        <button onClick={() => setOpen(true)}>🎨 Open semantic painter</button>
        {open && (
          <SemanticPainter
            onClose={() => setOpen(false)}
            onSubmit={(map) => {
              setOpen(false);
              generate(app, 'P16 semantic map → image', async () => [await synthesizeSemantic(map)]);
            }}
          />
        )}
      </section>
    );
  }
