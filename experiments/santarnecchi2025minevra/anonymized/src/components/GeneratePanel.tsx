import { useEffect, useRef, useState } from 'react';
import { describeScene, type Category, type Model3D, type Scene, type SvgImage } from '../../shared/types';
import { tool1Compose } from '../../shared/tools';
import { model1Generate, model2Generate } from '../api';
import { svgDataUrl, tool2Modify } from '../lib/tool2Modify';
import { ModelPreview } from './ModelPreview';

const N_CANDIDATES = 4;

type Slot = { status: 'loading' } | { status: 'done'; image: SvgImage } | { status: 'error'; error: string };
type Gen3D = { status: 'idle' } | { status: 'loading' } | { status: 'done'; model: Model3D } | { status: 'error'; error: string };

/**
 * Process 2:
 * r2+r3+r4 -[tool_1 compose]-> r5 -[model_1 generate]~-> r6* -[human select]-> r7_1
 * -[tool_2 modify]-> r7_2 -[model_2 generate]~-> r8 -[tool_3 compose]-> r9_1 (handled by onPlace)
 */
export function GeneratePanel({
  utterance,
  category,
  scene,
  onPlace,
}: {
  utterance: string;
  category: Category;
  scene: Scene;
  onPlace: (model: Model3D) => void;
}) {
  const [prompt, setPrompt] = useState<string | null>(null); // r5
  const [slots, setSlots] = useState<Slot[]>([]); // r6*
  const [chosen, setChosen] = useState<SvgImage | null>(null); // r7_1
  const [processed, setProcessed] = useState<SvgImage | null>(null); // r7_2
  const [gen3d, setGen3d] = useState<Gen3D>({ status: 'idle' }); // r8
  const [placed, setPlaced] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const abort3d = useRef<AbortController | null>(null);
  const sceneRef = useRef(scene);
  sceneRef.current = scene;

  useEffect(() => () => { abort.current?.abort(); abort3d.current?.abort(); }, []);

  const runSlot = (p: string, i: number, signal: AbortSignal) => {
    setSlots((s) => s.map((x, j) => (j === i ? { status: 'loading' } : x)));
    model1Generate(p, i, signal)
      .then((image) => setSlots((s) => s.map((x, j) => (j === i ? { status: 'done', image } : x))))
      .catch((e: Error) => {
        if (signal.aborted) return;
        setSlots((s) => s.map((x, j) => (j === i ? { status: 'error', error: e.message } : x)));
      });
  };

  // [tool_1 compose] then [model_1 generate]~
  const generate = () => {
    abort.current?.abort();
    abort3d.current?.abort();
    const p = tool1Compose(utterance, category, scene);
    setPrompt(p);
    setChosen(null);
    setProcessed(null);
    setGen3d({ status: 'idle' });
    setPlaced(false);
    setSlots(Array.from({ length: N_CANDIDATES }, () => ({ status: 'loading' })));
    const ac = new AbortController();
    abort.current = ac;
    for (let i = 0; i < N_CANDIDATES; i++) runSlot(p, i, ac.signal);
  };

  const regenerateSlot = (i: number) => {
    if (!prompt || !abort.current) return;
    runSlot(prompt, i, abort.current.signal);
  };

  // [model_2 generate]~ on r7_2, then [tool_3 compose] via onPlace
  const run3d = (img: SvgImage) => {
    abort3d.current?.abort();
    const ac = new AbortController();
    abort3d.current = ac;
    setGen3d({ status: 'loading' });
    setPlaced(false);
    model2Generate(img.svg, img.title, describeScene(sceneRef.current), ac.signal)
      .then((model) => {
        setGen3d({ status: 'done', model });
        onPlace(model); // [tool_3 compose] r8 + r4 -> r9_1
        setPlaced(true);
      })
      .catch((e: Error) => {
        if (!ac.signal.aborted) setGen3d({ status: 'error', error: e.message });
      });
  };

  // [human select] r6* -> r7_1, then [tool_2 modify] r7_1 -> r7_2
  const select = (img: SvgImage) => {
    setChosen(img);
    const out = tool2Modify(img);
    setProcessed(out);
    run3d(out);
  };

  const busy = slots.some((s) => s.status === 'loading');

  return (
    <div className="flow">
      <button className="primary" disabled={!utterance} onClick={generate}>
        {prompt ? 'Generate new candidates' : 'Generate candidates'}
      </button>
      {!utterance && <p className="muted small">Speak a request first.</p>}

      {prompt && (
        <details className="composed" open>
          <summary>Composed prompt</summary>
          <pre>{prompt}</pre>
        </details>
      )}

      {slots.length > 0 && (
        <>
          <h3>
            Candidates {busy && <span className="spinner" />} <span className="muted small">— pick one</span>
          </h3>
          <div className="grid">
            {slots.map((s, i) => (
              <div key={i} className={`tile ${s.status === 'done' && chosen?.id === s.image.id ? 'selected' : ''}`}>
                {s.status === 'loading' && <div className="placeholder"><span className="spinner" /> drawing…</div>}
                {s.status === 'error' && (
                  <div className="placeholder error">
                    {s.error}
                    <button className="small" onClick={() => regenerateSlot(i)}>Retry</button>
                  </div>
                )}
                {s.status === 'done' && (
                  <>
                    <button className="tile-img" onClick={() => select(s.image)} title={`Use “${s.image.title}”`}>
                      <img src={svgDataUrl(s.image.svg)} alt={s.image.title} />
                    </button>
                    <div className="tile-foot">
                      <span>{s.image.title}</span>
                      <button className="link small" onClick={() => regenerateSlot(i)} title="Regenerate this candidate">↻</button>
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
        </>
      )}

      {chosen && processed && (
        <>
          <h3>From image to 3D</h3>
          <div className="pipeline">
            <figure>
              <img className="checker" src={svgDataUrl(chosen.svg)} alt="chosen" />
              <figcaption>Chosen</figcaption>
            </figure>
            <span className="arrow">→</span>
            <figure>
              <img className="checker" src={svgDataUrl(processed.svg)} alt="background removed" />
              <figcaption>Background removed</figcaption>
            </figure>
            <span className="arrow">→</span>
            <figure>
              {gen3d.status === 'loading' && <div className="placeholder"><span className="spinner" /> building 3D…</div>}
              {gen3d.status === 'error' && (
                <div className="placeholder error">
                  {gen3d.error}
                  <button className="small" onClick={() => run3d(processed)}>Retry</button>
                </div>
              )}
              {gen3d.status === 'done' && <ModelPreview model={gen3d.model} />}
              <figcaption>3D object</figcaption>
            </figure>
          </div>
          {gen3d.status === 'done' && (
            <p className="small">
              {placed ? '✓ Added to the scene. Drag it into place on the right.' : ''}{' '}
              <button className="link small" onClick={() => run3d(processed)}>Rebuild 3D and add another</button>
            </p>
          )}
        </>
      )}
    </div>
  );
}
