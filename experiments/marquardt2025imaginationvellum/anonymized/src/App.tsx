import { useMemo, useState } from 'react';
import { useAppState } from './store.ts';
import { BoardCanvas, emptyDraft, type CanvasTool, type Draft } from './components/BoardCanvas.tsx';
import { ComposePanel } from './components/ComposePanel.tsx';
import { PromptsPanel } from './components/PromptsPanel.tsx';
import { RefineDialog } from './components/RefineDialog.tsx';
import { CollageEditor } from './components/CollageEditor.tsx';
import { PalettePanel } from './components/PalettePanel.tsx';
import { StructurePanel } from './components/StructurePanel.tsx';
import { ELEMENT_KINDS, type BoardElement, type ElementKind, type GraphNode, type ImageElement, type Rect } from './types.ts';
import { captionImage, generateImage, modifyImage } from './api.ts';
import {
  composeBlendRequest, composeBoxPrompts, composeGenerateRequest, composeRestyleRequest, composeSketchEditRequests,
  composeSketchPrompt, currentSrc, cutoutsFromRects, extractBoxMetrics, extractSceneGraph, intersection, isGenerated,
  placeImage, placeImages, replaceImageVersion, translateImageEdit, type Cutout, type TargetedRequest,
} from './tools.ts';

type ModeId = 'compose' | 'region' | 'layout' | 'sketch' | 'restyle' | 'sketch-edit' | 'move' | 'resize' | 'collage' | 'palette' | 'structure';
interface Mode { id: ModeId; label: string; proc: string; tool: CanvasTool; help: string; group: string; needs?: 'svg' | 'generated' }

const MODES: Mode[] = [
  { id: 'compose', group: 'Board', label: 'Compose', proc: 'P1', tool: 'elements', help: 'Add text, shapes and images; move and resize them. Write prompts on the right.' },
  { id: 'region', group: 'Create', label: 'Generate in region', proc: 'P2', tool: 'rect', help: 'Drag a region on the board (text inside it becomes the subject), pick a kind, generate.' },
  { id: 'layout', group: 'Create', label: 'Layout → images', proc: 'P3', tool: 'rects', help: 'Draw one or more boxes. Each box gets a prompt from your content and style prompts and its own image.' },
  { id: 'sketch', group: 'Create', label: 'Sketch → image', proc: 'P7', tool: 'strokes', help: 'Scribble a rough sketch on the board; it becomes one finished image in place.' },
  { id: 'restyle', group: 'Create', label: 'Restyle region', proc: 'P8', tool: 'rect', help: 'Drag over several elements to redraw them as one harmonised image in your style.' },
  { id: 'sketch-edit', group: 'Edit images', label: 'Sketch edit', proc: 'P4', tool: 'rect+strokes', needs: 'svg', help: 'Drag a region over images, then sketch inside it what should appear there.' },
  { id: 'move', group: 'Edit images', label: 'Move object', proc: 'P5', tool: 'rect+move', needs: 'generated', help: 'Drag a box around an object in a generated image, then drag the orange box to where it should go.' },
  { id: 'resize', group: 'Edit images', label: 'Resize object', proc: 'P6', tool: 'rect+resize', needs: 'generated', help: 'Drag a box around an object in a generated image, then pull the orange corner to its new size.' },
  { id: 'collage', group: 'Edit images', label: 'Collage', proc: 'P9', tool: 'rects', needs: 'generated', help: 'Drag boxes over parts of generated images to cut them out, then arrange and blend them.' },
  { id: 'palette', group: 'Inspect', label: 'Palette', proc: 'P11', tool: 'none', help: 'See the colours used on the board and reduce them to the ones you keep.' },
  { id: 'structure', group: 'Inspect', label: 'Structure', proc: 'P12', tool: 'rect', help: 'Drag a region to see the tree of elements and shapes inside it.' },
];

export default function App() {
  const s = useAppState();
  const { board, commit } = s;
  const [modeId, setModeId] = useState<ModeId>('compose');
  const [draft, setDraft] = useState<Draft>(emptyDraft());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pending, setPending] = useState<Rect[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [kind, setKind] = useState<ElementKind>('illustration');
  const [refineId, setRefineId] = useState<string | null>(null);
  const [cutouts, setCutouts] = useState<Cutout[] | null>(null);
  const [graph, setGraph] = useState<GraphNode | null>(null);
  const [describing, setDescribing] = useState(false);

  const mode = MODES.find((m) => m.id === modeId)!;
  const selected = board.elements.find((e) => e.id === selectedId);
  const hasSvg = board.elements.some((e) => e.kind === 'image' && e.format === 'svg');
  const hasGenerated = board.elements.some(isGenerated);
  const available = (m: Mode) => !m.needs || (m.needs === 'svg' ? hasSvg : hasGenerated);

  const switchMode = (id: ModeId) => { setModeId(id); setDraft(emptyDraft()); setGraph(null); setError(''); if (id !== 'compose') setSelectedId(null); };

  /** Runs a model job with loading placeholders and error reporting (the `~` handling). */
  const run = async (rects: Rect[], job: () => Promise<void>) => {
    setBusy(true); setError(''); setPending(rects);
    try { await job(); setDraft(emptyDraft()); } catch (e) { setError((e as Error).message); } finally { setBusy(false); setPending([]); }
  };

  /** Runs model_1 modify for each targeted request and commits every result as a new image version. */
  const runTargeted = (reqs: TargetedRequest[], label: string, origin: ImageElement['origin']) => {
    if (!reqs.length) { setError('The selection does not touch any image this mode can edit.'); return; }
    const rects = reqs.map((r) => board.elements.find((e) => e.id === r.elementId)!).map((e) => ({ x: e.x, y: e.y, w: e.w, h: e.h }));
    return run(rects, async () => {
      const results = await Promise.allSettled(reqs.map((r) => modifyImage(r.request)));
      commit((b) => results.reduce((acc, res, i) => (res.status === 'fulfilled' ? replaceImageVersion(acc, reqs[i].elementId, res.value, origin) : acc), b), label);
      const failed = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
      if (failed.length) throw new Error(`${failed.length} of ${reqs.length} edits failed: ${failed[0].reason?.message ?? failed[0].reason}`);
    });
  };

  // ---- Process 2 ----
  const region = draft.rects[0];
  const generateRequest = useMemo(() => (modeId === 'region' && region ? composeGenerateRequest(board, region, kind) : null), [modeId, region, board, kind]); // r6
  const doRegion = () => generateRequest && run([region], async () => {
    const svg = await generateImage(generateRequest); // r7
    commit((b) => placeImage(b, region, svg, 'p2-region', generateRequest.prompt), 'generate in region (r8)');
  });

  // ---- Process 3 ----
  const metrics = useMemo(() => (modeId === 'layout' ? extractBoxMetrics(board, draft.rects) : []), [modeId, board, draft.rects]); // r10*
  const boxPrompts = useMemo(() => { try { return composeBoxPrompts(metrics, s.contentPrompts, s.stylePrompts); } catch { return null; } }, [metrics, s.contentPrompts, s.stylePrompts]); // r11*
  const doLayout = () => boxPrompts && run(draft.rects, async () => {
    const boxes = draft.rects;
    const results = await Promise.allSettled(boxPrompts.map((prompt, i) => generateImage({ prompt, width: Math.round(boxes[i].w), height: Math.round(boxes[i].h) }))); // r12*
    const ok = results.flatMap((r, i) => (r.status === 'fulfilled' ? [{ rect: boxes[i], svg: r.value, prompt: boxPrompts[i] }] : []));
    if (ok.length) commit((b) => placeImages(b, ok, 'p3-layout'), 'layout images (r13)');
    const failed = results.find((r) => r.status === 'rejected') as PromiseRejectedResult | undefined;
    if (failed) throw new Error(`${results.length - ok.length} of ${results.length} images failed: ${failed.reason?.message ?? failed.reason}`);
  });

  // ---- Process 7 ----
  const sketchPlan = useMemo(() => { try { return modeId === 'sketch' && draft.strokes.length ? composeSketchPrompt(board, draft.strokes, s.contentPrompts, s.stylePrompts) : null; } catch { return null; } }, [modeId, draft.strokes, board, s.contentPrompts, s.stylePrompts]); // r30
  const doSketch = () => sketchPlan && run([sketchPlan.rect], async () => {
    const svg = await generateImage(sketchPlan.request); // r31
    commit((b) => placeImage(b, sketchPlan.rect, svg, 'p7-sketch', sketchPlan.prompt), 'sketch to image (r32)');
  });

  // ---- Process 8 ----
  const doRestyle = () => region && run([region], async () => {
    const svg = await modifyImage(composeRestyleRequest(board, region, s.contentPrompts, s.stylePrompts)); // r34 → r35
    commit((b) => placeImage(b, region, svg, 'p8-restyle'), 'restyle region (r36)');
  });

  // ---- Processes 4, 5, 6 ----
  const doSketchEdit = () => region && runTargeted(composeSketchEditRequests(board, region, draft.strokes, s.contentPrompts, s.stylePrompts), 'sketch edit (r18)', 'p4-sketch-edit');
  const doMoveResize = (op: 'move' | 'resize') => region && draft.target && runTargeted(translateImageEdit(board, region, draft.target, op), op === 'move' ? 'move object (r23)' : 'resize object (r28)', op === 'move' ? 'p5-move' : 'p6-resize');

  // ---- Process 9 ----
  const openCollage = () => {
    const cs = cutoutsFromRects(board, draft.rects); // r37*
    if (!cs.length) { setError('None of the boxes overlaps a generated image.'); return; }
    setCutouts(cs);
  };
  const doBlend = (collageSvg: string, w: number, h: number) => {
    const scale = Math.min(1, 520 / w);
    const rect = { x: (board.width - w * scale) / 2, y: (board.height - h * scale) / 2, w: w * scale, h: h * scale };
    run([rect], async () => {
      const svg = await modifyImage(composeBlendRequest(collageSvg, w, h)); // r39 → r40
      commit((b) => placeImage(b, rect, svg, 'p9-collage'), 'collage blend (r41)');
      setCutouts(null);
    });
  };

  // ---- Process 12 ----
  const doStructure = () => region && setGraph(extractSceneGraph(board, region)); // r48

  // ---- Processes 10 / 14 / regenerate ----
  const refineEl = board.elements.find((e) => e.id === refineId) as ImageElement | undefined;
  const describe = async (el: ImageElement) => {
    setDescribing(true); setError('');
    try {
      const caption = await captionImage(currentSrc(el)); // r51
      commit((b) => ({ ...b, elements: b.elements.map((e) => (e.id === el.id ? { ...e, caption } : e)) }), 'describe image');
    } catch (e) { setError((e as Error).message); } finally { setDescribing(false); }
  };
  const regenerate = (el: ImageElement) => run([el], async () => {
    const svg = await generateImage({ prompt: el.prompt!, width: el.w, height: el.h });
    commit((b) => replaceImageVersion(b, el.id, svg), 'regenerate image');
  });

  const onElementChange = (id: string, patch: Partial<BoardElement>, label: string) =>
    commit((b) => ({ ...b, elements: b.elements.map((e) => (e.id === id ? ({ ...e, ...patch } as BoardElement) : e)) }), label, true);

  const highlight = mode.needs === 'generated' ? isGenerated : mode.needs === 'svg' ? (e: BoardElement) => e.kind === 'image' && e.format === 'svg' : undefined;
  const touched = region ? board.elements.filter((e) => (mode.needs === 'generated' ? isGenerated(e) : e.kind === 'image') && intersection(e, region)).length : 0;

  return (
    <div className="app">
      <nav className="modes">
        <h1>System X</h1>
        {['Board', 'Create', 'Edit images', 'Inspect'].map((g) => (
          <div key={g} className="mode-group">
            <h5>{g}</h5>
            {MODES.filter((m) => m.group === g).map((m) => (
              <button key={m.id} className={`mode ${m.id === modeId ? 'active' : ''}`} disabled={!available(m) || busy} onClick={() => switchMode(m.id)}
                title={available(m) ? m.help : m.needs === 'generated' ? 'Generate images first' : 'Add an image first'}>
                <span>{m.label}</span><span className="proc">{m.proc}</span>
              </button>
            ))}
          </div>
        ))}
        <div className="history">
          <h5>History</h5>
          <div className="row">
            <button onClick={() => s.goTo(s.index - 1)} disabled={s.index === 0 || busy}>Undo</button>
            <button onClick={() => s.goTo(s.index + 1)} disabled={s.index === s.history.length - 1 || busy}>Redo</button>
          </div>
          <ol>
            {s.history.map((h, i) => (
              <li key={i} className={i === s.index ? 'active' : ''} onClick={() => !busy && s.goTo(i)}>{h.label}</li>
            )).reverse().slice(0, 12)}
          </ol>
          <button className="small danger" onClick={() => confirm('Clear the board, prompts and history?') && s.reset()}>New board</button>
        </div>
      </nav>

      <main>
        <div className="toolbar">
          <strong>{mode.label}</strong> <span className="muted">{mode.help}</span>
          {(draft.rects.length > 0 || draft.strokes.length > 0) && <button className="small" onClick={() => setDraft(emptyDraft())} disabled={busy}>Clear selection</button>}
        </div>
        <div className="canvas-wrap">
          <BoardCanvas board={board} tool={busy ? 'none' : mode.tool} draft={draft} setDraft={setDraft} selectedId={selectedId} onSelect={setSelectedId}
            onElementChange={onElementChange} pending={pending} highlight={highlight} rectColor={modeId === 'structure' ? '#059669' : undefined} />
        </div>
        {error && <div className="error banner">{error} <button className="icon" onClick={() => setError('')}>×</button></div>}

        <div className="action-bar">
          {modeId === 'region' && (<>
            <div className="seg">{ELEMENT_KINDS.map((k) => <button key={k} className={k === kind ? 'active' : ''} onClick={() => setKind(k)}>{k}</button>)}</div>
            {generateRequest && <span className="muted request">Subject: {generateRequest.prompt}</span>}
            <button className="primary" disabled={!generateRequest || busy} onClick={doRegion}>Generate</button>
          </>)}
          {modeId === 'layout' && (<>
            {!s.contentPrompts.length && <span className="warn">Add content prompts first (right panel).</span>}
            <button className="primary" disabled={!draft.rects.length || !boxPrompts || busy} onClick={doLayout}>Generate {draft.rects.length || ''} image{draft.rects.length === 1 ? '' : 's'}</button>
          </>)}
          {modeId === 'sketch' && (<>
            {sketchPlan && <span className="muted request">Prompt: {sketchPlan.prompt}</span>}
            <button className="primary" disabled={!sketchPlan || busy} onClick={doSketch}>Turn sketch into image</button>
          </>)}
          {modeId === 'restyle' && <button className="primary" disabled={!region || busy} onClick={doRestyle}>Restyle region</button>}
          {modeId === 'sketch-edit' && (<>
            <span className="muted">{region ? `${touched} image(s) in region · ${draft.strokes.length} stroke(s)` : 'Step 1: drag a region'}</span>
            <button className="primary" disabled={!region || !draft.strokes.length || busy} onClick={doSketchEdit}>Apply sketch edit</button>
          </>)}
          {(modeId === 'move' || modeId === 'resize') && (<>
            <span className="muted">{region ? `${touched} generated image(s) touched` : 'Step 1: drag around the object'}</span>
            <button className="primary" disabled={!region || !draft.target || busy} onClick={() => doMoveResize(modeId)}>{modeId === 'move' ? 'Move object' : 'Resize object'}</button>
          </>)}
          {modeId === 'collage' && <button className="primary" disabled={!draft.rects.length || busy} onClick={openCollage}>Arrange {draft.rects.length} cut-out(s)…</button>}
          {modeId === 'structure' && <button className="primary" disabled={!region} onClick={doStructure}>Show structure</button>}
        </div>

        {modeId === 'layout' && draft.rects.length > 0 && (
          <table className="metrics">
            <thead><tr><th>#</th><th>size</th><th>aspect</th><th>area</th><th>position</th><th>prompt (r11)</th></tr></thead>
            <tbody>{metrics.map((m, i) => (
              <tr key={i}><td>{i + 1}</td><td>{m.w}×{m.h}</td><td>{m.aspect}</td><td>{(m.areaShare * 100).toFixed(1)}%</td><td>{m.position}</td><td>{boxPrompts?.[i] ?? '—'}</td></tr>
            ))}</tbody>
          </table>
        )}
        {modeId === 'structure' && graph && <StructurePanel graph={graph} />}
      </main>

      <aside className="side">
        {modeId === 'compose' && (
          <ComposePanel board={board} selected={selected} commit={commit} onSelect={setSelectedId}
            onRefine={(el) => setRefineId(el.id)} onDescribe={describe} onRegenerate={regenerate} describing={describing} />
        )}
        {modeId === 'palette' && <PalettePanel board={board} onApply={(b) => commit(b, 'palette applied (r46)')} />}
        <PromptsPanel contentPrompts={s.contentPrompts} stylePrompts={s.stylePrompts} setPrompts={s.setPrompts} expandedPrompt={s.expandedPrompt} setExpanded={s.setExpanded} />
      </aside>

      {refineEl && (
        <RefineDialog el={refineEl} onClose={() => setRefineId(null)}
          onNewVersion={(svg) => commit((b) => replaceImageVersion(b, refineEl.id, svg), 'refine image (r7)')}
          onPickVersion={(i) => commit((b) => ({ ...b, elements: b.elements.map((e) => (e.id === refineEl.id ? { ...e, current: i } : e)) }), 'pick image version')} />
      )}
      {cutouts && <CollageEditor board={board} cutouts={cutouts} busy={busy} onBlend={doBlend} onClose={() => setCutouts(null)} />}
    </div>
  );
}
