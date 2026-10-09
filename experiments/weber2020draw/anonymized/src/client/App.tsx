import { useRef, useState } from "react";
import type { Blend, Format, Params, Region } from "../shared/types.ts";
import { trainModel, translateModel } from "./api.ts";
import { composeImage } from "./compose.ts";
import { exportImage } from "./exportImage.ts";
import { fileToSource, svgDataUrl, svgToPng } from "./imaging.ts";
import { RegionEditor } from "./components/RegionEditor.tsx";
import { PaintLayer, PaintLayerHandle } from "./components/PaintLayer.tsx";
import { ParamsPanel } from "./components/ParamsPanel.tsx";
import { History } from "./components/History.tsx";
import { ExportPanel, PaintPanel, RefinePanel } from "./components/Panels.tsx";
import { makeSample } from "./sample.ts";

/** r1 — artifact visual */
interface Source {
  dataUrl: string;
  width: number;
  height: number;
}

/** One completed round: r2 + r3 + r4 at the end of a process. */
export interface Round {
  id: number;
  label: string;
  region: Region;
  params: Params;
  svg: string;
  png: string;
  warning?: string;
}

type Mode = "paint" | "refocus" | "export";
type Phase = null | "compose" | "train" | "translate";

let nextId = 1;

export function App() {
  const [source, setSource] = useState<Source | null>(null); // r1
  const [region, setRegion] = useState<Region | null>(null); // r2 (committed)
  const [draftRegion, setDraftRegion] = useState<Region | null>(null); // r2_2 while modifying
  const [rounds, setRounds] = useState<Round[]>([]);
  const [current, setCurrent] = useState<Round | null>(null); // r3 + r4 shown
  const [mode, setMode] = useState<Mode>("paint");
  const [phase, setPhase] = useState<Phase>(null);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState<(() => void) | null>(null);
  const [lastRun, setLastRun] = useState<(() => void) | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [view, setView] = useState<"render" | "source">("render");

  // process 2 state
  const paintRef = useRef<PaintLayerHandle>(null);
  const [brushColor, setBrushColor] = useState("#e4572e");
  const [brushSize, setBrushSize] = useState(10);
  const [hasStrokes, setHasStrokes] = useState(false);
  const [blend, setBlend] = useState<Blend>({ opacity: 1, scale: 1 }); // r6
  const [composite, setComposite] = useState<string | null>(null); // r7

  // process 3 state
  const [budget, setBudget] = useState(40); // r8

  const busy = phase !== null;
  const W = source?.width ?? 0;
  const H = source?.height ?? 0;

  async function guarded(run: () => Promise<void>) {
    setError(null);
    setRetry(null);
    try {
      await run();
      setLastRun(() => () => guarded(run));
    } catch (e) {
      setError((e as Error).message);
      setRetry(() => () => guarded(run));
    } finally {
      setPhase(null);
    }
  }

  /** [model translate] then record the round (closing the loop back to r4 + r2 + r3). */
  async function translateAndCommit(label: string, params: Params, reg: Region) {
    setPhase("translate");
    const { svg, warning } = await translateModel({ params, region: reg });
    const png = await svgToPng(svg, W, H);
    const round: Round = { id: nextId++, label, region: reg, params, svg, png, warning };
    setRounds((rs) => [...rs, round]);
    setCurrent(round);
    setRegion(reg);
    setDraftRegion(null);
    setView("render");
  }

  // ---- process 1: r1 + r2 -> [model train] -> r3 -> [model translate] -> r4
  const runInitial = () =>
    guarded(async () => {
      if (!source || !region) return;
      setPhase("train");
      const params = await trainModel({ mode: "initial", image: source.dataUrl, region, width: W, height: H });
      await translateAndCommit("fit", params, region);
    });

  // ---- process 2: [human generate] r5, [human specify] r6, [tool compose] r7, [model train], [model translate]
  const runRefit = () => {
    if (!current || !paintRef.current) return;
    const strokes = paintRef.current.toDataUrl();
    const base = current;
    const reg = region!;
    const b = blend;
    return guarded(async () => {
      setPhase("compose");
      const r7 = await composeImage(base.png, strokes, b, reg, W, H);
      setComposite(r7);
      setPhase("train");
      const params = await trainModel({ mode: "refit", image: r7, region: reg, width: W, height: H, params: base.params, blend: b });
      await translateAndCommit("paint", params, reg);
      paintRef.current?.clear();
      setHasStrokes(false);
    });
  };

  // ---- process 3: [human modify] r2_2, [human specify] r8, [model train], [model translate]
  const runRefocus = () => {
    if (!current) return;
    const base = current;
    const reg = draftRegion ?? region!;
    const n = budget;
    return guarded(async () => {
      setPhase("train");
      const params = await trainModel({ mode: "refocus", image: base.png, region: reg, width: W, height: H, params: base.params, budget: n });
      await translateAndCommit("refocus", params, reg);
    });
  };

  // ---- process 4: [human select] r9 -> [tool execute] -> r10
  const runExport = (f: Format) => exportImage(current!.svg, W, H, f);

  async function onUpload(file: File | Blob | undefined) {
    if (!file) return;
    const src = await fileToSource(file as File);
    reset();
    setSource(src);
  }

  function reset() {
    setRegion(null);
    setDraftRegion(null);
    setRounds([]);
    setCurrent(null);
    setComposite(null);
    setError(null);
    setLastRun(null);
    setHasStrokes(false);
  }

  const restore = (r: Round) => {
    setCurrent(r);
    setRegion(r.region);
    setDraftRegion(null);
    setView("render");
  };

  const previous = current ? rounds[rounds.findIndex((r) => r.id === current.id) - 1]?.params ?? null : null;
  const showRender = current && view === "render";
  const phaseText: Record<Exclude<Phase, null>, string> = {
    compose: "Composing strokes onto the render…",
    train: "Model is fitting parameters…",
    translate: "Model is translating parameters into an image…",
  };

  return (
    <div className="app">
      <header>
        <h1>System X</h1>
        <span className="sub">fit · render · paint · refocus · export</span>
        <div className="spacer" />
        <label className="button">
          Load image
          <input type="file" accept="image/*" hidden onChange={(e) => onUpload(e.target.files?.[0])} />
        </label>
        <button onClick={async () => onUpload(await makeSample())}>Sample</button>
      </header>

      {!source ? (
        <div
          className="drop"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            onUpload(e.dataTransfer.files[0]);
          }}
        >
          <p>Drop an image here, or use <em>Load image</em> / <em>Sample</em>.</p>
        </div>
      ) : (
        <main>
          <section className="stage-col">
            <div className="stage-tabs">
              <button className={!showRender ? "on" : ""} onClick={() => setView("source")}>r1 · source</button>
              <button className={showRender ? "on" : ""} disabled={!current} onClick={() => setView("render")}>r4 · render</button>
              {current?.warning && <span className="warn">⚠ {current.warning}</span>}
            </div>
            <div className="stage" style={{ aspectRatio: `${W} / ${H}` }}>
              <img src={showRender ? svgDataUrl(current!.svg) : source.dataUrl} alt="" draggable={false} />
              {showRender && mode === "paint" && (
                <PaintLayer ref={paintRef} width={W} height={H} color={brushColor} size={brushSize} onStroke={() => setHasStrokes(true)} />
              )}
              {!(showRender && mode === "paint") && (
                <RegionEditor
                  width={W}
                  height={H}
                  region={region}
                  draft={current ? draftRegion : null}
                  editable={!busy && (!current || (showRender === true && mode === "refocus"))}
                  onChange={(r) => (current ? setDraftRegion(r) : setRegion(r))}
                  highlight={hover !== null && current ? current.params.primitives[hover] : null}
                />
              )}
              {busy && (
                <div className="busy">
                  <div className="spinner" />
                  {phaseText[phase!]}
                </div>
              )}
            </div>
            {!current && (
              <div className="start">
                <p className="hint">Drag on the image to select the region (r2) the model should focus on.</p>
                <button className="primary" disabled={!region || busy} onClick={runInitial}>
                  Fit &amp; render
                </button>
              </div>
            )}
            {error && (
              <div className="error">
                {error} {retry && <button onClick={retry}>Retry</button>}
              </div>
            )}
            <History rounds={rounds} currentId={current?.id ?? null} onRestore={restore} />
          </section>

          <aside>
            {current && (
              <>
                <div className="modes">
                  {(["paint", "refocus", "export"] as Mode[]).map((m) => (
                    <button key={m} className={mode === m ? "on" : ""} onClick={() => { setMode(m); setView("render"); }}>
                      {m === "paint" ? "Paint & refit" : m === "refocus" ? "Refocus & refine" : "Export"}
                    </button>
                  ))}
                </div>
                {mode === "paint" && (
                  <PaintPanel
                    color={brushColor}
                    size={brushSize}
                    blend={blend}
                    hasStrokes={hasStrokes}
                    busy={busy}
                    composite={composite}
                    onColor={setBrushColor}
                    onSize={setBrushSize}
                    onBlend={setBlend}
                    onClear={() => {
                      paintRef.current?.clear();
                      setHasStrokes(false);
                    }}
                    onRefit={runRefit}
                  />
                )}
                {mode === "refocus" && (
                  <RefinePanel
                    budget={budget}
                    changed={draftRegion !== null}
                    busy={busy}
                    onBudget={setBudget}
                    onReset={() => setDraftRegion(null)}
                    onRefocus={runRefocus}
                  />
                )}
                {mode === "export" && <ExportPanel onExport={runExport} />}
                {lastRun && !busy && (
                  <button className="regen" onClick={lastRun}>↻ Regenerate last step</button>
                )}
                <ParamsPanel params={current.params} previous={previous} onHover={setHover} />
              </>
            )}
            {!current && (
              <div className="panel">
                <h3>How it works</h3>
                <ol>
                  <li>Select a region on the source image.</li>
                  <li>The model fits a numeric representation (r3): primitives with position, size, rotation, colour, opacity — more detail inside the region.</li>
                  <li>A second model call translates the numbers into an image (r4).</li>
                  <li>Then paint &amp; refit, refocus the region, or export.</li>
                </ol>
              </div>
            )}
          </aside>
        </main>
      )}
    </div>
  );
}
