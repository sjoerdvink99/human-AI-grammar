import { useEffect, useRef, useState } from "react";
import { api } from "./api";
import { Camera } from "./components/Camera";
import { EmbeddingPanel } from "./components/EmbeddingPanel";
import { Gallery } from "./components/Gallery";
import { Paper } from "./components/Paper";
import { RoundView } from "./components/RoundView";
import { openProjector, projectView, translateRequestToCapture, type CaptureSourceHandle } from "./pipeline";
import {
  REQUEST_MODES,
  type CaptureSource,
  type ColorEmbedding,
  type Layer,
  type ProjectedView,
  type Request,
  type Round,
  type TrainingPalette,
} from "./types";

const REQUEST_HINT: Record<Request, string> = {
  harmonious: "colours that sit comfortably with yours",
  contrasting: "colours that make yours stand out",
  calm: "soft, low-saturation colours",
  vivid: "saturated, energetic colours",
};

export default function App() {
  const [palettes, setPalettes] = useState<TrainingPalette[]>([]);
  const [embedding, setEmbedding] = useState<ColorEmbedding | null>(null);
  const [source, setSource] = useState<CaptureSource>("paper");
  const [color, setColor] = useState("#e76f51");
  const [rounds, setRounds] = useState<Round[]>([]); // earlier rounds are kept (loop of process 2)
  const [current, setCurrent] = useState<string | null>(null);
  const [phase, setPhase] = useState<"idle" | "processing" | "matching">("idle");
  const [error, setError] = useState<string | null>(null);
  const [projected, setProjected] = useState<ProjectedView | null>(null);
  const [chosen, setChosen] = useState<number | null>(null);
  const [layers, setLayers] = useState<{ completion: number; layers: Layer[]; selected: number | null } | null>(null);
  const paperRef = useRef<CaptureSourceHandle>(null);
  const cameraRef = useRef<CaptureSourceHandle>(null);

  useEffect(() => {
    api.trainingPalettes().then(setPalettes).catch((e) => setError(String(e)));
    api.colorEmbedding().then(setEmbedding).catch((e) => setError(String(e)));
  }, []);

  const round = rounds.find((r) => r.id === current) ?? null;

  const show = (v: ProjectedView) => {
    setProjected(v);
    projectView(v); // [tool_3 execute]
  };

  const updateRound = (r: Round) => setRounds((rs) => rs.map((x) => (x.id === r.id ? { ...x, ...r } : x)));

  /** Process 2, triggered by [human specify] (request) */
  const suggest = async (request: Request) => {
    setError(null);
    setChosen(null);
    setLayers(null);
    try {
      const capture = translateRequestToCapture(source === "paper" ? paperRef.current : cameraRef.current); // [tool_1 translate]
      setPhase("processing");
      const r = await api.startRound(capture, request, source); // modify -> extract -> compose
      r.capture = capture;
      setRounds((rs) => [...rs, r]);
      setCurrent(r.id);
      setPhase("matching");
      const done = await api.match(r.id); // match -> select -> modify
      updateRound(done);
      if (done.projected_view && done.completed_mandalas?.length) {
        show({ which: 1, image: done.projected_view, caption: `all ${done.completed_mandalas.length} completions` });
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setPhase("idle");
    }
  };

  /** Process 3 */
  const projectCompletion = async (index: number) => {
    if (!round) return;
    setChosen(index);
    setLayers(null);
    try {
      const res = await api.selectCompletion(round.id, index);
      show({ which: 2, image: res.projected_view, caption: `completion ${index + 1}` });
    } catch (e) {
      setError(String(e));
    }
  };

  /** Process 4 */
  const projectLayer = async (index: number, x: number, y: number) => {
    if (!round) return;
    setChosen(index);
    try {
      const res = await api.layer(round.id, { completion_index: index, x, y });
      setLayers({ completion: index, layers: res.layers, selected: res.selected_index });
      if (res.projected_view && res.selected_index !== null) {
        const l = res.layers[res.selected_index];
        show({ which: 3, image: res.projected_view, caption: `completion ${index + 1}, layer ${l.segment_id} (${l.color})` });
      }
    } catch (e) {
      setError(String(e));
    }
  };

  return (
    <div className="app">
      <header>
        <h1>System X <span className="muted">· mandala colouring with AI palettes</span></h1>
        <button onClick={openProjector}>Open projector window</button>
      </header>

      <main>
        <div className="col left">
          <section className="panel">
            <div className="row">
              <h2>sketch + mandala</h2>
              <div className="seg-toggle">
                {(["paper", "camera"] as const).map((s) => (
                  <button key={s} className={source === s ? "on" : ""} onClick={() => setSource(s)}>
                    {s === "paper" ? "Digital paper" : "Camera"}
                  </button>
                ))}
              </div>
            </div>
            {/* the paper stays mounted so the drawing survives switching to the camera */}
            <div style={{ display: source === "paper" ? "block" : "none" }}>
              <Paper ref={paperRef} color={color} onColorChange={setColor}
                swatches={round?.suggested_colors?.map((s) => s.hex) ?? []} />
            </div>
            {source === "camera" && <Camera ref={cameraRef} />}
          </section>

          <section className="panel request">
            <h2>Ask for colours <span className="tag">request</span></h2>
            <div className="request-buttons">
              {REQUEST_MODES.map((m) => (
                <button key={m} disabled={phase !== "idle"} onClick={() => suggest(m)} title={REQUEST_HINT[m]}>
                  {m}
                  <small>{REQUEST_HINT[m]}</small>
                </button>
              ))}
            </div>
            {phase !== "idle" && (
              <p className="loading">{phase === "processing" ? "Capturing and segmenting…" : "Model is matching colours…"}</p>
            )}
            {error && <p className="error">{error}</p>}
            <p className="muted">
              Keep colouring, then ask again — each request is a new round and earlier rounds stay below.
            </p>
          </section>
        </div>

        <div className="col right">
          <section className="panel">
            <h2>projected_view {projected && <span className="tag">view {projected.which}</span>}</h2>
            {projected ? (
              <div className="projection">
                <img src={projected.image} alt="projected view" />
                <p className="muted">{projected.caption} — mirrored in the projector window.</p>
              </div>
            ) : (
              <p className="muted">Nothing projected yet.</p>
            )}
          </section>

          {round && <RoundView round={round} matching={phase === "matching"} onUseColor={(c) => { setColor(c); setSource("paper"); }} />}

          {round?.completed_mandalas && round.completed_mandalas.length > 0 && (
            <Gallery completions={round.completed_mandalas} onProject={projectCompletion} onPickLayer={projectLayer}
              layers={layers} chosen={chosen} busy={phase !== "idle"} />
          )}

          {rounds.length > 1 && (
            <section className="panel">
              <h2>Earlier rounds</h2>
              <div className="rounds">
                {rounds.map((r, i) => (
                  <button key={r.id} className={r.id === current ? "on" : ""}
                    onClick={() => { setCurrent(r.id); setChosen(null); setLayers(null); }}>
                    {r.capture && <img src={r.capture} alt="" />}
                    <span>#{i + 1} {r.request}</span>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      </main>

      <EmbeddingPanel palettes={palettes} embedding={embedding}
        onTrained={(e, p) => { setEmbedding(e); setPalettes(p); }}
        highlight={round?.suggested_colors?.map((s) => s.hex) ?? []} />
    </div>
  );
}
