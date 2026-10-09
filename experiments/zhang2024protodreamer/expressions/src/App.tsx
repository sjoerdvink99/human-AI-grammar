import { useEffect, useMemo, useRef, useState } from "react";
import { generateInitialScheme, refineRegions } from "./api";
import { Board } from "./components/Board";
import { DragPanel } from "./components/DragPanel";
import { InpaintPanel } from "./components/InpaintPanel";
import { PromptPanel } from "./components/PromptPanel";
import { RequirementsPanel } from "./components/RequirementsPanel";
import { StylePicker } from "./components/StylePicker";
import { styleById } from "./domain/styles";
import type {
  CapturedImage, PhysicalModel, PlacedBlock, Scheme, SpokenRequirements, StyleId,
} from "./domain/types";
import { captureBoard, capturePhoto, masksFromCapture } from "./tools/capture";
import { composePrompt } from "./tools/compose";
import { extractPrompts } from "./tools/extract";
import type { MaskExtraction } from "./tools/masks";
import { svgDataUrl } from "./tools/svg";

const CANDIDATE_COUNT = 3;
let schemeCounter = 0;
const makeScheme = (svg: string, origin: Scheme["origin"], note?: string): Scheme => ({
  id: `s${++schemeCounter}`, svg, origin, note, createdAt: Date.now(),
});

type GenPhase = "idle" | "generating" | "refining" | "select" | "error";
type Tab = "inpaint" | "drag" | "rebuild";

const STARTER: PlacedBlock[] = [
  { uid: "s1", materialId: "rd-4x1", category: "road", col: 0, row: 3, w: 4, h: 1 },
  { uid: "s2", materialId: "rd-4x1", category: "road", col: 4, row: 3, w: 4, h: 1 },
  { uid: "s3", materialId: "rd-4x1", category: "road", col: 8, row: 3, w: 4, h: 1 },
  { uid: "s4", materialId: "bld-2x2", category: "building", col: 1, row: 0, w: 2, h: 2 },
  { uid: "s5", materialId: "bld-2x1", category: "building", col: 4, row: 1, w: 2, h: 1 },
  { uid: "s6", materialId: "grn-3x2", category: "greenery", col: 7, row: 5, w: 3, h: 2 },
  { uid: "s7", materialId: "wat-2x2", category: "water", col: 1, row: 5, w: 2, h: 2 },
  { uid: "s8", materialId: "plz-2x2", category: "plaza", col: 4, row: 5, w: 2, h: 2 },
  { uid: "s9", materialId: "grn-1x1", category: "greenery", col: 9, row: 1, w: 1, h: 1 },
];

export default function App() {
  // ---- process 1 / 4 state
  const [physicalModel, setPhysicalModel] = useState<PhysicalModel>({ version: 1, blocks: STARTER });
  const [captures, setCaptures] = useState<CapturedImage[]>([]);
  const [boardDirty, setBoardDirty] = useState(true);
  const [spoken, setSpoken] = useState<SpokenRequirements | null>(null);
  const [requirements, setRequirements] = useState("");
  const [style, setStyle] = useState<StyleId | null>(null);
  const [masks, setMasks] = useState<MaskExtraction | null>(null);

  const [genPhase, setGenPhase] = useState<GenPhase>("idle");
  const [genError, setGenError] = useState<string | null>(null);
  const [initialScheme, setInitialScheme] = useState<Scheme | null>(null);
  const [candidates, setCandidates] = useState<Scheme[]>([]);
  const runToken = useRef(0);

  // ---- shared scheme state (processes 2, 3, 4) with history
  const [history, setHistory] = useState<Scheme[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const scheme = history.find((s) => s.id === currentId) ?? null;
  const [tab, setTab] = useState<Tab>("inpaint");

  const capture = captures[captures.length - 1] ?? null;

  // human compose / human modify on the physical model
  const onBoardChange = (blocks: PlacedBlock[]) => {
    setPhysicalModel((m) => ({
      // after a capture, the first change starts a new version (physical_model_1 → physical_model_2)
      version: capture && capture.version === m.version ? m.version + 1 : m.version,
      blocks,
    }));
    setBoardDirty(true);
  };

  // tool_1 translate
  const doCapture = () => {
    setCaptures((c) => [...c, captureBoard(physicalModel)]);
    setBoardDirty(false);
  };
  const onPhoto = async (file: File | undefined) => {
    if (!file) return;
    const img = await capturePhoto(file, physicalModel.version);
    setCaptures((c) => [...c, img]);
    setBoardDirty(false);
  };

  // tool_3 extract (colour masks) — recomputed whenever the capture changes
  useEffect(() => {
    let live = true;
    setMasks(null);
    if (capture) masksFromCapture(capture).then((m) => live && setMasks(m));
    return () => { live = false; };
  }, [capture]);

  // tool_3 extract (prompts) + tool_3 compose — deterministic, derived state
  const extraction = useMemo(
    () => (masks && requirements.trim() ? extractPrompts(requirements, masks.colorMasks) : null),
    [masks, requirements],
  );
  const composition = useMemo(
    () => (extraction && masks && style ? composePrompt(extraction.globalPrompt, style, extraction.localPrompts, masks.colorMasks) : null),
    [extraction, masks, style],
  );

  const canGenerate = !!(composition && masks && masks.colorMasks.length && style && genPhase !== "generating" && genPhase !== "refining");

  // model_1 generate~ → model_2 modify~ (runs as one chain; no human step between them)
  const runRefine = async (initial: Scheme, token: number) => {
    if (!extraction || !masks || !composition) return;
    setGenPhase("refining");
    setCandidates([]);
    const { svgs } = await refineRegions({
      initialScheme: initial.svg,
      localPrompts: extraction.localPrompts,
      colorMasks: masks.colorMasks,
      controlWeights: composition.controlWeights,
      count: CANDIDATE_COUNT,
    });
    if (token !== runToken.current) return;
    setCandidates(svgs.map((s, i) => makeScheme(s, "candidate", `Candidate ${String.fromCharCode(65 + i)}`)));
    setGenPhase("select");
  };

  const runGeneration = async (refineOnly = false) => {
    if (!composition || !masks || !style) return;
    const token = ++runToken.current;
    setGenError(null);
    try {
      let initial = initialScheme;
      if (!refineOnly || !initial) {
        setGenPhase("generating");
        setInitialScheme(null);
        setCandidates([]);
        const { svg } = await generateInitialScheme({
          styledPrompt: composition.styledPrompt,
          layoutMap: masks.layoutMap,
          colorMasks: masks.colorMasks,
          controlWeights: composition.controlWeights,
          style,
        });
        if (token !== runToken.current) return;
        initial = makeScheme(svg, "initial", `Initial · ${styleById(style).label}`);
        setInitialScheme(initial);
      }
      await runRefine(initial, token);
    } catch (e) {
      if (token !== runToken.current) return;
      setGenError(e instanceof Error ? e.message : String(e));
      setGenPhase("error");
    }
  };

  // human select (candidate → scheme_1)
  const chooseCandidate = (c: Scheme) => {
    const s = makeScheme(c.svg, "candidate", c.note);
    setHistory((h) => [...h, s]);
    setCurrentId(s.id);
    setTimeout(() => document.getElementById("workspace")?.scrollIntoView({ behavior: "smooth" }), 50);
  };

  const acceptEdit = (origin: Scheme["origin"]) => (svg: string, note: string) => {
    const s = makeScheme(svg, origin, note);
    setHistory((h) => [...h, s]);
    setCurrentId(s.id);
  };

  const download = (s: Scheme) => {
    const a = document.createElement("a");
    a.href = svgDataUrl(s.svg);
    a.download = `scheme-${s.id}.svg`;
    a.click();
  };

  const stepDone = {
    compose: physicalModel.blocks.length > 0,
    capture: !!capture && !boardDirty,
    speak: requirements.trim().length > 0,
    style: !!style,
    prompts: !!composition,
    scheme: !!scheme,
  };

  return (
    <div className="app">
      <header>
        <h1>System&nbsp;X <span>block model → design scheme studio</span></h1>
        <ol className="stepper">
          {([
            ["compose", "Build"], ["capture", "Capture"], ["speak", "Speak"], ["style", "Style"],
            ["prompts", "Prompts"], ["scheme", "Pick scheme"],
          ] as const).map(([k, label], i) => (
            <li key={k} className={stepDone[k] ? "done" : ""}>{i + 1}. {label}</li>
          ))}
        </ol>
      </header>

      <main>
        {/* ---------------- left: physical table ---------------- */}
        <section className="col-left">
          <div className="card">
            <h2>Physical model <span className="ver">physical_model_{physicalModel.version}</span></h2>
            <Board model={physicalModel} onChange={onBoardChange} />
            <div className="row">
              <button className="primary" onClick={doCapture} disabled={!physicalModel.blocks.length}>📷 Capture top-down</button>
              <label className="button-like">
                Upload photo
                <input type="file" accept="image/*" hidden onChange={(e) => onPhoto(e.target.files?.[0])} />
              </label>
              {capture && boardDirty && <span className="warn small">Model changed since last capture</span>}
            </div>
          </div>
          {capture && (
            <div className="card">
              <h2>Captured image <span className="ver">captured_image_{capture.version}</span></h2>
              <img className="capture" src={capture.dataUrl} alt="captured top-down view" />
              {captures.length > 1 && (
                <div className="capture-history">
                  {captures.slice(0, -1).reverse().map((c, i) => (
                    <figure key={i}><img src={c.dataUrl} alt="" /><figcaption>v{c.version} ({c.source})</figcaption></figure>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>

        {/* ---------------- right: pipeline ---------------- */}
        <section className="col-right">
          <div className={`card ${!capture ? "locked" : ""}`}>
            <h2>Spoken requirements</h2>
            <RequirementsPanel
              spoken={spoken}
              requirements={requirements}
              onSpoken={setSpoken}
              onRequirements={setRequirements}
              disabled={!capture}
            />
          </div>

          <div className={`card ${!requirements.trim() ? "locked" : ""}`}>
            <h2>Style</h2>
            <StylePicker value={style} onChange={setStyle} disabled={!requirements.trim()} />
          </div>

          {extraction && masks && (
            <div className="card">
              <h2>Prompts &amp; masks <span className="ver">tool_3 extract · compose</span></h2>
              <PromptPanel
                globalPrompt={extraction.globalPrompt}
                styledPrompt={composition?.styledPrompt ?? null}
                localPrompts={extraction.localPrompts}
                colorMasks={masks.colorMasks}
                controlWeights={composition?.controlWeights ?? null}
              />
              {!masks.colorMasks.length && <p className="error small">No coloured regions found in the capture.</p>}
            </div>
          )}

          <div className={`card ${!composition ? "locked" : ""}`}>
            <h2>Generate schemes</h2>
            <div className="row">
              <button className="primary" onClick={() => runGeneration(false)} disabled={!canGenerate}>
                {genPhase === "generating" ? "Generating…" : genPhase === "refining" ? "Refining regions…" : initialScheme ? "↻ Generate again" : "✨ Generate schemes"}
              </button>
              {initialScheme && (genPhase === "select" || genPhase === "error") && (
                <button onClick={() => runGeneration(true)}>↻ New candidates from same initial</button>
              )}
              {capture && initialScheme && boardDirty && <span className="warn small">Recapture to use the changed model</span>}
            </div>
            {genError && <p className="error small">{genError}</p>}
            {(genPhase !== "idle" || initialScheme) && (
              <div className="gen-grid">
                <figure className="initial">
                  {initialScheme ? <img src={svgDataUrl(initialScheme.svg)} alt="initial scheme" /> : <div className="skeleton">model_1 drawing the initial scheme…</div>}
                  <figcaption>initial_scheme (model_1)</figcaption>
                </figure>
                <div className="candidates">
                  {genPhase === "refining" &&
                    Array.from({ length: CANDIDATE_COUNT }, (_, i) => (
                      <figure key={i}><div className="skeleton">model_2 refining regions…</div><figcaption>candidate {String.fromCharCode(65 + i)}</figcaption></figure>
                    ))}
                  {candidates.map((c) => (
                    <figure key={c.id} className="candidate" onClick={() => chooseCandidate(c)} title="Choose this scheme">
                      <img src={svgDataUrl(c.svg)} alt={c.note} />
                      <figcaption>{c.note} <button className="primary tiny">Choose</button></figcaption>
                    </figure>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* ---------------- scheme workspace: processes 2, 3, 4 ---------------- */}
          {scheme && (
            <div className="card" id="workspace">
              <h2>Scheme <span className="ver">{scheme.note}</span>
                <button className="tiny right" onClick={() => download(scheme)}>Download SVG</button>
              </h2>
              <div className="tabs">
                <button className={tab === "inpaint" ? "active" : ""} onClick={() => setTab("inpaint")}>🖌 Edit a region</button>
                <button className={tab === "drag" ? "active" : ""} onClick={() => setTab("drag")}>✋ Drag points</button>
                <button className={tab === "rebuild" ? "active" : ""} onClick={() => setTab("rebuild")}>🧱 Change the model</button>
              </div>
              {tab === "inpaint" && <InpaintPanel scheme={scheme} onAccept={acceptEdit("inpaint")} />}
              {tab === "drag" && <DragPanel scheme={scheme} onAccept={acceptEdit("drag")} />}
              {tab === "rebuild" && (
                <div className="panel-body">
                  <p className="hint">Rearrange the blocks on the table (left) while comparing with the scheme, then recapture.</p>
                  <div className="pair">
                    <figure><img src={svgDataUrl(scheme.svg)} alt="scheme" /><figcaption>scheme</figcaption></figure>
                    <figure>
                      {capture ? <img src={capture.dataUrl} alt="capture" /> : <div className="skeleton" />}
                      <figcaption>captured_image_{capture?.version}{boardDirty ? " (outdated)" : ""}</figcaption>
                    </figure>
                  </div>
                  <div className="row">
                    <button className="primary" onClick={doCapture} disabled={!boardDirty}>📷 Recapture physical_model_{physicalModel.version}</button>
                    <button onClick={() => runGeneration(false)} disabled={!canGenerate || boardDirty}>✨ Generate from new capture</button>
                  </div>
                </div>
              )}
              {history.length > 1 && (
                <div className="history">
                  <span className="small muted">History</span>
                  {history.map((h) => (
                    <figure key={h.id} className={h.id === currentId ? "current" : ""} onClick={() => setCurrentId(h.id)} title={`Restore: ${h.note ?? h.origin}`}>
                      <img src={svgDataUrl(h.svg)} alt="" />
                      <figcaption>{h.note ?? h.origin}</figcaption>
                    </figure>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
