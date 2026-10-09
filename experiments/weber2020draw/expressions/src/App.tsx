import { useRef, useState } from 'react';
import { CanvasEditor, type EditMode } from './components/CanvasEditor';
import {
  BrushControls,
  ExportChoicePicker,
  GeneratorPanel,
  IterationsInput,
  RoundsPanel,
} from './components/Panels';
import { getProvider, type GeneratorHandle, type TrainProgress } from './model/provider';
import { backendName } from './model/dip';
import type { DamagedImage, ExportChoice, GeneratorInfo, Mask, PaintLayer, Restoration, Round } from './state/types';
import { cloneMask, emptyMask, maskCoverage } from './state/types';
import { blankImage, composePaintedImage, paintPixelCount, weightsOutsideMask } from './tools/compose';
import { executeExport } from './tools/export';
import { loadDamagedImage, sampleDamagedImage } from './tools/image';

const provider = getProvider();
/** Process 1 has no human-specified iteration count; this is the fixed default. */
const INITIAL_ITERATIONS = 1200;

type Tab = 'paint' | 'mask' | 'export';

interface Training {
  label: string;
  progress: TrainProgress | null;
}

export default function App() {
  // ---- representations -------------------------------------------------------
  const [damagedImage, setDamagedImage] = useState<DamagedImage | null>(null);
  const [mask, setMask] = useState<Mask | null>(null); // mask_1 (current)
  const [draftMask, setDraftMask] = useState<Mask | null>(null); // mask_2 while editing (process 3)
  const [restoration, setRestoration] = useState<Restoration | null>(null);
  const [paintLayer, setPaintLayer] = useState<PaintLayer | null>(null);
  const [paintIterations, setPaintIterations] = useState(300);
  const [maskIterations, setMaskIterations] = useState(300);
  const [exportChoice, setExportChoice] = useState<ExportChoice>('png-full');
  const [generatorInfo, setGeneratorInfo] = useState<GeneratorInfo | null>(null);
  const generator = useRef<GeneratorHandle | null>(null);

  // ---- loop history ------------------------------------------------------------
  const [rounds, setRounds] = useState<Round[]>([]);
  const [activeRoundId, setActiveRoundId] = useState<number | null>(null);
  const snapshots = useRef(new Map<number, { weights: unknown; info: GeneratorInfo }>());

  // ---- UI state ----------------------------------------------------------------
  const [tab, setTab] = useState<Tab>('paint');
  const [training, setTraining] = useState<Training | null>(null);
  const [preview, setPreview] = useState<ImageData | null>(null);
  const [peek, setPeek] = useState<Round | null>(null);
  const [showDamaged, setShowDamaged] = useState(false);
  const [showMask, setShowMask] = useState(true);
  const [brushSize, setBrushSize] = useState(12);
  const [erase, setErase] = useState(false);
  const [color, setColor] = useState('#6f9a4b');
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  const busy = training !== null;

  // ---- start state -------------------------------------------------------------
  const reset = (img: DamagedImage, m?: Mask) => {
    snapshots.current.forEach((s) => provider.disposeSnapshot(s.weights));
    snapshots.current.clear();
    generator.current = null;
    setDamagedImage(img);
    setMask(m ?? emptyMask(img.working.width, img.working.height));
    setDraftMask(null);
    setRestoration(null);
    setPaintLayer(blankImage(img.working.width, img.working.height));
    setGeneratorInfo(null);
    setRounds([]);
    setActiveRoundId(null);
    setError(null);
    setStatus(null);
    setTab('paint');
  };

  const onUpload = async (file: File | undefined) => {
    if (!file) return;
    try {
      reset(await loadDamagedImage(file));
    } catch {
      setError('Could not read that file as an image.');
    }
  };

  const onSample = () => {
    const { image, mask: m } = sampleDamagedImage();
    reset(image, m);
  };

  // ---- shared: [model train] -> [model translate] -> new round ----------------
  const trainAndTranslate = async (
    label: string,
    origin: Round['origin'],
    target: ImageData,
    weights: Float32Array,
    iterations: number,
    newMask: Mask,
  ) => {
    const g = generator.current!;
    setError(null);
    setStatus(null);
    abort.current = new AbortController();
    setTraining({ label, progress: null });
    const before = g.info().iterations;
    try {
      const info = await provider.train(g, {
        target,
        weights,
        iterations,
        signal: abort.current.signal,
        onProgress: (p) => {
          setTraining({ label, progress: p });
          if (p.preview) setPreview(p.preview);
        },
      });
      const restored = await provider.translate(g);
      const id = (rounds.at(-1)?.id ?? 0) + 1;
      snapshots.current.set(id, { weights: provider.snapshot(g), info });
      const round: Round = {
        id,
        origin,
        restoration: restored,
        mask: cloneMask(newMask),
        generatorVersion: info.version,
        iterationsThisRound: info.iterations - before,
        finalLoss: info.lossHistory.at(-1) ?? NaN,
      };
      if (!rounds.length) setShowMask(false); // reveal the first restoration unobscured
      setRounds((rs) => [...rs, round]);
      setActiveRoundId(id);
      setRestoration(restored); // loop: back to restoration_1 + mask_1 + generator_1
      setMask(cloneMask(newMask));
      setGeneratorInfo(info);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setTraining(null);
      setPreview(null);
      abort.current = null;
    }
  };

  // ---- process 1 ---------------------------------------------------------------
  const runInitialRestoration = async () => {
    if (!damagedImage || !mask) return;
    if (maskCoverage(mask) === 0) {
      setError('Paint the damaged areas first: the mask is empty.');
      return;
    }
    const { width, height } = damagedImage.working;
    generator.current = await provider.create(width, height);
    setGeneratorInfo(generator.current.info());
    await trainAndTranslate(
      'Training generator on the damaged image',
      'process 1: initial restoration',
      damagedImage.working,
      weightsOutsideMask(mask),
      INITIAL_ITERATIONS,
      mask,
    );
  };

  // ---- process 2 ---------------------------------------------------------------
  const runPaintRound = async () => {
    if (!restoration || !mask || !paintLayer) return;
    if (paintPixelCount(paintLayer) === 0) {
      setError('Paint some guidance strokes first.');
      return;
    }
    const painted = composePaintedImage(restoration, paintLayer, mask); // [tool compose]
    await trainAndTranslate(
      'Fine-tuning generator on the painted image',
      'process 2: paint guidance',
      painted.image,
      painted.weights,
      paintIterations,
      mask,
    );
    setPaintLayer(blankImage(restoration.width, restoration.height));
  };

  // ---- process 3 ---------------------------------------------------------------
  const startMaskEdit = () => {
    if (mask) setDraftMask(cloneMask(mask));
  };
  const runMaskRound = async () => {
    if (!restoration || !draftMask) return;
    if (maskCoverage(draftMask) === 0) {
      setError('The edited mask is empty: mark the region to re-synthesize.');
      return;
    }
    const m2 = draftMask;
    await trainAndTranslate(
      'Fine-tuning generator with the edited mask',
      'process 3: mask edit',
      restoration,
      weightsOutsideMask(m2),
      maskIterations,
      m2,
    );
    setDraftMask(cloneMask(m2));
  };

  // ---- process 4 ---------------------------------------------------------------
  const runExport = async () => {
    if (!restoration || !mask || !damagedImage) return;
    try {
      const r = await executeExport(exportChoice, restoration, mask, damagedImage);
      setStatus(`Saved ${r.fileName} (${Math.round(r.bytes / 1024)} KB)`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  // ---- loop history: revert ----------------------------------------------------
  const revert = (r: Round) => {
    const snap = snapshots.current.get(r.id);
    if (!snap || !generator.current) return;
    provider.restore(generator.current, snap.weights, snap.info);
    setGeneratorInfo(snap.info);
    setRestoration(r.restoration);
    setMask(cloneMask(r.mask));
    setDraftMask(tab === 'mask' ? cloneMask(r.mask) : null);
    setActiveRoundId(r.id);
    setPeek(null);
  };

  // ---- what the main view shows ----------------------------------------------
  let base: ImageData | null = null;
  let viewMask: Mask | null = null;
  let viewPaint: PaintLayer | null = null;
  let mode: EditMode = 'view';
  let caption = '';
  if (damagedImage) {
    if (training) {
      base = preview ?? restoration ?? damagedImage.working;
      viewMask = mask;
      caption = preview ? 'Live generator output' : 'Starting…';
    } else if (peek) {
      base = peek.restoration;
      viewMask = peek.mask;
      caption = `Round #${peek.id} (hover preview)`;
    } else if (showDamaged || !restoration) {
      base = damagedImage.working;
      viewMask = mask;
      mode = restoration ? 'view' : 'mask';
      caption = restoration ? 'Damaged image' : 'Damaged image — paint the mask over damaged areas';
    } else if (tab === 'paint') {
      base = restoration;
      viewMask = mask;
      viewPaint = paintLayer;
      mode = 'paint';
      caption = 'Restoration — paint colour guidance';
    } else if (tab === 'mask') {
      base = restoration;
      viewMask = draftMask ?? mask;
      mode = draftMask ? 'mask' : 'view';
      caption = draftMask ? 'Restoration — edit the mask' : 'Restoration';
    } else {
      base = restoration;
      caption = 'Restoration';
    }
  }

  const progress = training?.progress;

  return (
    <div className="app">
      <header>
        <h1>System X</h1>
        <span className="muted">Interactive restoration with a per-image trained generator</span>
        <div className="spacer" />
        <label className="button">
          Upload damaged image
          <input type="file" accept="image/*" hidden disabled={busy} onChange={(e) => onUpload(e.target.files?.[0])} />
        </label>
        <button onClick={onSample} disabled={busy}>
          Load sample
        </button>
      </header>

      <aside className="left">
        {!damagedImage && (
          <section className="panel">
            <h3>Start</h3>
            <p>Upload a damaged photo or load the sample. Then paint over the damaged areas to build the mask.</p>
          </section>
        )}

        {damagedImage && !restoration && (
          <section className="panel">
            <h3>1 · Mask the damage</h3>
            <BrushControls
              brushSize={brushSize}
              setBrushSize={setBrushSize}
              erase={erase}
              setErase={setErase}
              drawLabel="Mask"
            />
            <p className="muted small">
              Mask covers {mask ? (maskCoverage(mask) * 100).toFixed(1) : 0}% of the image.{' '}
              <button className="link" disabled={busy} onClick={() => mask && setMask(emptyMask(mask.width, mask.height))}>
                Clear
              </button>
            </p>
            <button className="primary" disabled={busy} onClick={runInitialRestoration}>
              Train & restore ({INITIAL_ITERATIONS} iterations)
            </button>
          </section>
        )}

        {restoration && (
          <>
            <nav className="tabs">
              <button className={tab === 'paint' ? 'on' : ''} disabled={busy} onClick={() => { setTab('paint'); setDraftMask(null); }}>
                2 · Paint
              </button>
              <button className={tab === 'mask' ? 'on' : ''} disabled={busy} onClick={() => { setTab('mask'); startMaskEdit(); }}>
                3 · Mask
              </button>
              <button className={tab === 'export' ? 'on' : ''} disabled={busy} onClick={() => { setTab('export'); setDraftMask(null); }}>
                4 · Export
              </button>
            </nav>

            {tab === 'paint' && (
              <section className="panel">
                <h3>Guide with paint</h3>
                <p className="muted small">
                  Paint rough colours where the restoration is wrong. The generator is fine-tuned to follow them.
                </p>
                <BrushControls
                  brushSize={brushSize}
                  setBrushSize={setBrushSize}
                  erase={erase}
                  setErase={setErase}
                  color={color}
                  setColor={setColor}
                  drawLabel="Paint"
                />
                <IterationsInput label="Paint iterations" value={paintIterations} onChange={setPaintIterations} />
                <div className="row">
                  <button className="primary" disabled={busy} onClick={runPaintRound}>
                    Apply paint & retrain
                  </button>
                  <button
                    disabled={busy}
                    onClick={() => paintLayer && setPaintLayer(blankImage(paintLayer.width, paintLayer.height))}
                  >
                    Clear paint
                  </button>
                </div>
              </section>
            )}

            {tab === 'mask' && (
              <section className="panel">
                <h3>Edit the mask</h3>
                <p className="muted small">
                  Add regions to re-synthesize, or erase regions to keep. The generator is fine-tuned with the new mask.
                </p>
                <BrushControls
                  brushSize={brushSize}
                  setBrushSize={setBrushSize}
                  erase={erase}
                  setErase={setErase}
                  drawLabel="Mask"
                />
                <p className="muted small">
                  Edited mask covers {draftMask ? (maskCoverage(draftMask) * 100).toFixed(1) : 0}%.{' '}
                  <button className="link" disabled={busy} onClick={startMaskEdit}>
                    Reset to current mask
                  </button>{' '}
                  <button className="link" disabled={busy} onClick={() => draftMask && setDraftMask(emptyMask(draftMask.width, draftMask.height))}>
                    Clear
                  </button>
                </p>
                <IterationsInput label="Mask iterations" value={maskIterations} onChange={setMaskIterations} />
                <button className="primary" disabled={busy} onClick={runMaskRound}>
                  Apply mask & retrain
                </button>
              </section>
            )}

            {tab === 'export' && (
              <section className="panel">
                <h3>Export</h3>
                <ExportChoicePicker value={exportChoice} onChange={setExportChoice} />
                <button className="primary" disabled={busy} onClick={runExport}>
                  Export
                </button>
              </section>
            )}

            <section className="panel">
              <label className="check">
                <input type="checkbox" checked={showMask} onChange={(e) => setShowMask(e.target.checked)} /> Show mask overlay
              </label>
              <button
                className="hold"
                disabled={busy}
                onPointerDown={() => setShowDamaged(true)}
                onPointerUp={() => setShowDamaged(false)}
                onPointerLeave={() => setShowDamaged(false)}
              >
                Hold to compare with damaged image
              </button>
            </section>
          </>
        )}

        {error && <div className="error">{error}</div>}
        {status && <div className="status">{status}</div>}
      </aside>

      <main>
        {base ? (
          <CanvasEditor
            base={base}
            mask={viewMask}
            showMask={showMask || !restoration || mode === 'mask'}
            paintLayer={viewPaint}
            mode={busy ? 'view' : mode}
            brushSize={brushSize}
            erase={erase}
            color={color}
            onMaskEdit={(m) => (restoration ? setDraftMask(m) : setMask(m))}
            onPaintEdit={setPaintLayer}
            onPickColor={setColor}
            caption={caption}
          />
        ) : (
          <div className="empty">No image loaded.</div>
        )}
        {training && (
          <div className="progress">
            <div>
              {training.label}
              {progress && (
                <>
                  {' '}— iteration {progress.iteration}/{progress.total}, loss {progress.loss.toExponential(2)}
                </>
              )}
            </div>
            <div className="bar">
              <div style={{ width: `${progress ? (100 * progress.iteration) / progress.total : 0}%` }} />
            </div>
            <button onClick={() => abort.current?.abort()}>Stop early</button>
          </div>
        )}
      </main>

      <aside className="right">
        <GeneratorPanel info={generatorInfo} backend={backendName()} />
        <RoundsPanel rounds={rounds} activeId={activeRoundId} disabled={busy} onPeek={busy ? () => {} : setPeek} onRevert={revert} />
      </aside>
    </div>
  );
}
