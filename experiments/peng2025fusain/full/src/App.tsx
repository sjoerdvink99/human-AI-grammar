import { useCallback, useState } from 'react';
import type { CanvasDoc, GeneratedImage, GenerationMode, Pen, Region, StrokeStyle } from './types';
import { SourcePanel } from './panels/SourcePanel';
import { PenPanel, type PenSettings } from './panels/PenPanel';
import { GeneratePanel } from './panels/GeneratePanel';
import { CanvasView } from './components/CanvasView';
import { extractObject, extractTexture, imageToCanvas, uid } from './tools/extract';
import { extractPalette } from './tools/palette';
import { canvasPng, decomposeGlobal, decomposeTextFirst, regionsToMask } from './tools/decompose';
import { compositeInMask, svgToPng } from './tools/composite';
import { requestGeneration } from './api';

export default function App() {
  // canvas_* with version history (undo/redo keeps earlier versions, incl. before process 10 replaces it)
  const [history, setHistory] = useState<{ past: CanvasDoc[]; present: CanvasDoc; future: CanvasDoc[] }>({
    past: [],
    present: { items: [] },
    future: [],
  });
  const canvas = history.present;
  const commit = useCallback(
    (doc: CanvasDoc) => setHistory((h) => ({ past: [...h.past.slice(-99), h.present], present: doc, future: [] })),
    [],
  );
  const undo = () =>
    setHistory((h) => (h.past.length ? { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] } : h));
  const redo = () =>
    setHistory((h) => (h.future.length ? { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) } : h));

  const [pen, setPen] = useState<Pen>('object');
  const [settings, setSettings] = useState<PenSettings>({
    basicColor: '#222222',
    basicWidth: 4,
    colors: [],
    color: null,
    colorWidth: 36,
    texture: null,
    textureWidth: 60,
  });
  const set = (patch: Partial<PenSettings>) => setSettings((s) => ({ ...s, ...patch }));
  const [generationRegions, setGenerationRegions] = useState<Region[]>([]);
  const [textPrompt, setTextPrompt] = useState('');
  const [gallery, setGallery] = useState<GeneratedImage[]>([]);
  const [toast, setToast] = useState<string | null>(null);

  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  // Processes 2/3/4: a region circled on a source image is extracted according to the active pen.
  const onSourceRegion = (img: HTMLImageElement, region: Region) => {
    try {
      if (pen === 'object') {
        const object = extractObject(img, region);
        commit({ items: [...canvas.items, object] });
        flash('Object added to the canvas — drag to place, corner to resize.');
      } else if (pen === 'color') {
        const colors = extractPalette(img, region);
        set({ colors, color: null });
      } else if (pen === 'texture') {
        set({ texture: extractTexture(img, region, settings.texture ?? undefined) });
      }
    } catch (e) {
      flash((e as Error).message);
    }
  };

  const strokeStyle: StrokeStyle | null =
    pen === 'basic'
      ? { pen: 'basic', color: settings.basicColor }
      : pen === 'color' && settings.color
        ? { pen: 'color', color: settings.color }
        : pen === 'texture' && settings.texture
          ? { pen: 'texture', texture: settings.texture }
          : null;
  const strokeWidth = pen === 'basic' ? settings.basicWidth : pen === 'color' ? settings.colorWidth : settings.textureWidth;

  const updateJob = (id: string, patch: Partial<GeneratedImage>) =>
    setGallery((g) => g.map((x) => (x.id === id ? { ...x, ...patch } : x)));

  /** Runs the model step for a job whose inputs (controls) were already prepared by tool_1. */
  const runJob = async (job: GeneratedImage) => {
    setGallery((g) => [job, ...g]);
    try {
      const c = job.controls;
      let png: string;
      let svg: string;
      if (job.mode === 'global') {
        svg = await requestGeneration({ mode: 'global', image_input: c.image_input, color_control: c.color_control, edge_control: c.edge_control, softedge_control: c.softedge_control });
        png = await svgToPng(svg);
      } else if (job.mode === 'local') {
        svg = await requestGeneration({ mode: 'local', canvas: c.canvas, mask: c.mask });
        png = await compositeInMask(c.canvas!, await svgToPng(svg), c.mask!);
      } else {
        svg = await requestGeneration({ mode: 'text', text_prompt: job.text_prompt, color_control: c.color_control, edge_control: c.edge_control });
        png = await svgToPng(svg);
      }
      updateJob(job.id, { status: 'done', png, svg });
    } catch (e) {
      updateJob(job.id, { status: 'error', error: (e as Error).message });
    }
  };

  const newJob = (mode: GenerationMode, controls: GeneratedImage['controls'], text_prompt?: string): GeneratedImage => ({
    id: uid(),
    mode,
    status: 'pending',
    controls,
    text_prompt,
    createdAt: Date.now(),
  });

  // Process 7 (no regions) or Process 8 (regions selected)
  const onImageFirst = async () => {
    if (canvas.items.length === 0) return flash('Compose something on the canvas first.');
    if (generationRegions.length === 0) {
      const controls = await decomposeGlobal(canvas); // [tool_1 decompose]
      runJob(newJob('global', controls)); // [model generate]~
    } else {
      const mask = regionsToMask(generationRegions); // [tool_1 translate]
      const png = await canvasPng(canvas);
      runJob(newJob('local', { canvas: png, mask })); // [model modify]~
    }
  };

  // Process 9
  const onTextFirst = async () => {
    if (!textPrompt.trim()) return;
    const controls = await decomposeTextFirst(canvas); // [tool_1 decompose]
    runJob(newJob('text', controls, textPrompt.trim())); // [model generate]~
  };

  const onRegenerate = (g: GeneratedImage) => runJob(newJob(g.mode, g.controls, g.text_prompt));

  // Process 10: [human select] image_to_reuse -> [tool_1 translate] -> canvas_2
  const onReuse = (g: GeneratedImage) => {
    if (!g.png) return;
    commit(imageToCanvas(g.png));
    setGenerationRegions([]);
    flash('Generated image is now the canvas — keep editing with any pen (Undo restores the previous canvas).');
  };

  return (
    <div className="app">
      <header>
        <h1>System X</h1>
        <span className="tagline">Compose visual prompts from inspiration, then generate.</span>
      </header>
      <main>
        <SourcePanel pen={pen} onRegion={onSourceRegion} />
        <section className="center">
          <PenPanel
            pen={pen}
            setPen={setPen}
            s={settings}
            set={set}
            regionsCount={generationRegions.length}
            clearRegions={() => setGenerationRegions([])}
            canUndo={history.past.length > 0}
            canRedo={history.future.length > 0}
            undo={undo}
            redo={redo}
            clear={() => commit({ items: [] })}
          />
          <CanvasView
            doc={canvas}
            pen={pen}
            strokeStyle={strokeStyle}
            strokeWidth={strokeWidth}
            regions={generationRegions}
            onCommit={commit}
            onRegionsChange={setGenerationRegions}
          />
          {toast && <div className="toast">{toast}</div>}
        </section>
        <GeneratePanel
          textPrompt={textPrompt}
          setTextPrompt={setTextPrompt}
          regionsCount={generationRegions.length}
          onImageFirst={onImageFirst}
          onTextFirst={onTextFirst}
          gallery={gallery}
          onRegenerate={onRegenerate}
          onReuse={onReuse}
          onRemove={(g) => setGallery((x) => x.filter((y) => y.id !== g.id))}
        />
      </main>
    </div>
  );
}
