import { useEffect, useState } from "react";
import { postRender } from "./api";
import CanvasView, { type Tool } from "./components/CanvasView";
import GeneratePanel from "./components/GeneratePanel";
import LayersPanel from "./components/LayersPanel";
import ReferenceViewer from "./components/ReferenceViewer";
import RenderingsPanel from "./components/RenderingsPanel";
import SearchPanel from "./components/SearchPanel";
import {
  CANVAS_H,
  CANVAS_W,
  currentCanvas,
  persist,
  uid,
  useAppState,
  type Layer,
  type ReferenceImage,
  type Rendering,
  type RenderingVersion,
} from "./state";
import { decomposeAll, decomposeForPrompt } from "./tools/decompose";
import { flatten, toPng, type Rect } from "./tools/raster";
import { rectToMask, renderingToCanvas } from "./tools/translate";

export default function App() {
  const [state, dispatch] = useAppState();
  const canvas = currentCanvas(state); // r3
  const [active, setActive] = useState<ReferenceImage | null>(null);
  const [tool, setTool] = useState<Tool>("move");
  const [color, setColor] = useState("#2f6fde");
  const [size, setSize] = useState(18);
  const [texture, setTexture] = useState<string | null>(null); // r10
  const [region, setRegion] = useState<Rect | null>(null); // r17
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => persist(state), [state]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.tagName === "INPUT" || t.tagName === "TEXTAREA") return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        dispatch({ type: e.shiftKey ? "redo" : "undo" });
      } else if ((e.key === "Delete" || e.key === "Backspace") && state.selectedLayerId) {
        dispatch({ type: "commitCanvas", canvas: { layers: canvas.layers.filter((l) => l.id !== state.selectedLayerId) }, select: null });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canvas, state.selectedLayerId, dispatch]);

  const flash = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2500);
  };

  /** P2 human compose / P3 human modify: place an extracted piece as a new layer */
  function addPiece(piece: { dataUrl: string; w: number; h: number; name: string }, kind: Layer["kind"] = "image") {
    const scale = Math.min(1, (CANVAS_W * 0.6) / piece.w, (CANVAS_H * 0.6) / piece.h);
    const w = piece.w * scale,
      h = piece.h * scale;
    const layer: Layer = {
      id: uid("layer"),
      kind,
      name: piece.name,
      src: piece.dataUrl,
      x: (CANVAS_W - w) / 2,
      y: (CANVAS_H - h) / 2,
      w,
      h,
      opacity: 1,
      visible: true,
    };
    dispatch({ type: "commitCanvas", canvas: { layers: [...canvas.layers, layer] }, select: layer.id });
    setTool("move");
    flash("Placed on canvas — drag to position, corner to scale");
  }

  async function runRender(version: RenderingVersion, endpoint: string, body: unknown, inputs: Rendering["inputs"], label: string) {
    const r: Rendering = { id: uid("r16"), version, status: "pending", createdAt: Date.now(), label, inputs, request: { endpoint, body } };
    dispatch({ type: "addRendering", rendering: r });
    try {
      const res = await postRender(endpoint, body);
      dispatch({ type: "updateRendering", id: r.id, patch: { status: "done", svg: res.svg, durationMs: res.durationMs } });
      dispatch({ type: "selectRendering", id: r.id });
    } catch (e) {
      dispatch({ type: "updateRendering", id: r.id, patch: { status: "error", error: e instanceof Error ? e.message : String(e) } });
    }
  }

  /** P7: tool_1 decompose -> model generate~ */
  async function renderMaps() {
    const d = await decomposeAll(canvas);
    void runRender(
      "r16_1",
      "/api/render",
      { mode: "maps", ...d },
      [
        { id: "r3", name: "canvas", src: d.r3 },
        { id: "r12", name: "edges", src: d.r12 },
        { id: "r13", name: "colour layout", src: d.r13 },
        { id: "r14", name: "composition", src: d.r14 },
        { id: "r15", name: "values", src: d.r15 },
      ],
      "rendered from canvas maps",
    );
  }

  /** P9: tool_1 decompose (colour + composition) -> model generate~ with r11 */
  async function renderPrompt() {
    const d = await decomposeForPrompt(canvas);
    void runRender(
      "r16_3",
      "/api/render",
      { mode: "prompt", r3: d.r3, r11: state.prompt, r13: d.r13, r14: d.r14 },
      [
        { id: "r3", name: "canvas", src: d.r3 },
        { id: "r13_2", name: "colour layout", src: d.r13 },
        { id: "r14_2", name: "composition", src: d.r14 },
      ],
      `“${state.prompt.trim()}”`,
    );
  }

  /** P8: tool_1 translate r17 -> r18, then model modify~ */
  async function renderRegion() {
    if (!region) return;
    const r18 = rectToMask(region);
    const r3 = toPng(await flatten(canvas));
    void runRender(
      "r16_2",
      "/api/render-region",
      { r3, r18 },
      [
        { id: "r3", name: "canvas", src: r3 },
        { id: "r18", name: "mask", src: r18.mask },
      ],
      `region ${Math.round(r18.rect.w)}×${Math.round(r18.rect.h)} at (${Math.round(r18.rect.x)}, ${Math.round(r18.rect.y)})`,
    );
  }

  /** P10: r19 -> tool_1 translate -> r3_2 (then human modify -> r3_3 on the canvas) */
  async function bringToCanvas(r: Rendering) {
    const { canvas: next, layer } = await renderingToCanvas(r, canvas);
    dispatch({ type: "commitCanvas", canvas: next, select: layer.id });
    setTool("move");
    flash("Rendering added as the top layer — keep editing");
  }

  const pending = state.renderings.filter((r) => r.status === "pending").length;

  return (
    <div className="app">
      <header>
        <h1>System X</h1>
        <span className="sub">collage → rendering</span>
      </header>
      <aside className="left">
        <SearchPanel activeId={active?.id ?? null} onOpen={setActive} />
        {active && (
          <section className="panel">
            <h2>Reference</h2>
            <ReferenceViewer
              image={active}
              onCompose={(p) => addPiece(p)}
              onAddSegment={(p) => addPiece(p)}
              onTexture={(t) => {
                setTexture(t);
                setTool("texture");
                flash("Texture brush ready — paint on the canvas");
              }}
            />
          </section>
        )}
      </aside>

      <main className="center">
        <div className="toolbar">
          {(
            [
              ["move", "Move"],
              ["brush", "Brush"],
              ["texture", "Texture"],
              ["eraser", "Eraser"],
              ["region", "Region"],
            ] as const
          ).map(([t, label]) => (
            <button
              key={t}
              className={tool === t ? "on" : ""}
              onClick={() => setTool(t)}
              disabled={t === "texture" && !texture}
              title={t === "texture" && !texture ? "Sample a texture from a reference first" : undefined}
            >
              {label}
            </button>
          ))}
          <span className="sep" />
          <input type="color" value={color} onChange={(e) => setColor(e.target.value)} title="Brush colour" />
          <input type="range" min={2} max={80} value={size} onChange={(e) => setSize(Number(e.target.value))} title={`Brush size ${size}`} />
          {texture && <span className="swatch small" style={{ backgroundImage: `url(${texture})` }} title="Current texture (r10)" />}
          <span className="sep" />
          <button onClick={() => dispatch({ type: "undo" })} disabled={state.cursor === 0}>
            Undo
          </button>
          <button onClick={() => dispatch({ type: "redo" })} disabled={state.cursor >= state.history.length - 1}>
            Redo
          </button>
          <button
            className="ghost"
            onClick={() => canvas.layers.length && confirm("Clear the canvas?") && dispatch({ type: "commitCanvas", canvas: { layers: [] }, select: null })}
          >
            Clear
          </button>
        </div>
        <CanvasView
          canvas={canvas}
          selectedLayerId={state.selectedLayerId}
          dispatch={dispatch}
          tool={tool}
          color={color}
          size={size}
          texture={texture}
          region={region}
          onRegion={setRegion}
        />
        <p className="hint center-hint">
          {tool === "move" && "Click a layer to select; drag to move; drag the corner handle to scale (Shift: free aspect). Delete removes it."}
          {tool === "brush" && "Paints onto the selected paint layer, or a new one."}
          {tool === "texture" && "Paints with the sampled texture."}
          {tool === "eraser" && "Erases from the selected layer."}
          {tool === "region" && "Drag a rectangle to choose a region to re-render."}
        </p>
        <LayersPanel canvas={canvas} selectedId={state.selectedLayerId} dispatch={dispatch} />
      </main>

      <aside className="right">
        <GeneratePanel
          prompt={state.prompt}
          onPrompt={(s) => dispatch({ type: "setPrompt", prompt: s })}
          region={region}
          canvasEmpty={canvas.layers.length === 0}
          pending={pending}
          onRenderMaps={() => void renderMaps()}
          onRenderPrompt={() => void renderPrompt()}
          onRenderRegion={() => void renderRegion()}
          onClearRegion={() => setRegion(null)}
          onPickRegion={() => setTool("region")}
        />
        <RenderingsPanel
          renderings={state.renderings}
          selectedId={state.selectedRenderingId}
          onSelect={(id) => dispatch({ type: "selectRendering", id })}
          onBringToCanvas={(r) => void bringToCanvas(r)}
          onRegenerate={(r) => void runRender(r.version, r.request.endpoint, r.request.body, r.inputs, r.label)}
          onRemove={(id) => dispatch({ type: "removeRendering", id })}
        />
      </aside>
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
