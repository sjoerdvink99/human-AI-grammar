// Processes 6 & 7: human specify (slide_request) → model_3 generate~ (illustration) → tool_3 compose (slide_1 / slide_2)
// Process 8: human specify (rationale_strategy) → model_1 generate~ (rationale) → human specify (confirmation) → tool_3 compose (slide_3)
import { useState } from "react";
import {
  RATIONALE_STRATEGIES,
  SLIDE_KINDS,
  type Perspective,
  type RationaleStrategy,
  type Slide,
  type SlideKind,
} from "../../shared/types.ts";
import { post } from "../api.ts";
import { composeRationaleSlide, composeSlide, svgDataUri } from "../compose.ts";
import { latest, type Project, type SetProject } from "../project.ts";
import { Choice, Status, useStep } from "./common.tsx";

const putSlide = (slides: Slide[], s: Slide) => [...slides.filter((x) => x.source !== s.source), s];

function PerspectiveSlidePanel({
  title,
  source,
  perspective,
  slide,
  onSlide,
}: {
  title: string;
  source: "slide_1" | "slide_2";
  perspective: Perspective | null;
  slide: Slide | undefined;
  onSlide: (s: Slide) => void;
}) {
  const { busy, error, run } = useStep();
  const [kind, setKind] = useState<SlideKind | null>(null); // slide_request_1 / slide_request_2

  async function make() {
    if (!perspective || !kind) return;
    await run("Drawing an illustration…", async () => {
      // model_3 generate~
      const { svg } = await post<{ svg: string }>("/api/illustration", { perspective, slideKind: kind });
      // tool_3 compose
      const label = `${title} · ${kind}`;
      onSlide({ id: `${source}-${Date.now()}`, source, label, svg: composeSlide(perspective, svg, kind, label), createdAt: Date.now() });
    });
  }

  return (
    <section className="card slide-panel">
      <h3>{title}</h3>
      {!perspective ? (
        <p className="muted small">Create a {title.toLowerCase()} first.</p>
      ) : (
        <>
          <p className="small">
            <strong>{perspective.title}</strong> — <span className="muted">{perspective.oneLiner}</span>
          </p>
          <Choice options={SLIDE_KINDS} value={kind} onChange={setKind} disabled={!!busy} />
          <div className="row">
            <button className="primary" disabled={!kind || !!busy} onClick={make}>
              ✦ {slide ? "Regenerate slide" : "Make slide"}
            </button>
            <Status busy={busy} error={error} />
          </div>
          {slide && <img className="slide-preview" src={svgDataUri(slide.svg)} alt={slide.label} />}
        </>
      )}
    </section>
  );
}

export default function SlidesView({ project, setProject }: { project: Project; setProject: SetProject }) {
  const td = latest(project.topdown.history);
  const bu = latest(project.bottomup.history);
  const slides = project.slides;
  const onSlide = (s: Slide) => setProject((p) => ({ ...p, slides: putSlide(p.slides, s) }));
  const { busy, error, run } = useStep();
  const r = project.rationale;
  const setR = (patch: Partial<Project["rationale"]>) => setProject((p) => ({ ...p, rationale: { ...p.rationale, ...patch } }));
  const slide3 = slides.find((s) => s.source === "slide_3");

  async function genRationale() {
    if (!bu || !r.strategy) return;
    const strategy = r.strategy;
    await run("Writing the rationale…", async () => {
      // model_1 generate~
      const { rationale } = await post<{ rationale: string }>("/api/rationale", { perspective: bu, strategy });
      setR({ text: rationale, confirmed: false });
    });
  }

  function accept() {
    if (!r.text) return;
    // human specify: rationale_confirmation_1 = accept → tool_3 compose → slide_3
    setR({ confirmed: true });
    const label = "Bottom-up · rationale";
    onSlide({ id: `slide_3-${Date.now()}`, source: "slide_3", label, svg: composeRationaleSlide(r.text, label), createdAt: Date.now() });
  }

  return (
    <div className="view">
      <header className="view-head">
        <h1>Slides</h1>
        <p className="muted">Turn each perspective into a slide with a generated illustration, and explain your bottom-up grouping on a rationale slide.</p>
      </header>
      <div className="two-col">
        <PerspectiveSlidePanel title="Top-down perspective" source="slide_1" perspective={td} slide={slides.find((s) => s.source === "slide_1")} onSlide={onSlide} />
        <PerspectiveSlidePanel title="Bottom-up perspective" source="slide_2" perspective={bu} slide={slides.find((s) => s.source === "slide_2")} onSlide={onSlide} />
      </div>

      <section className="card">
        <h3>Rationale slide (bottom-up)</h3>
        {!bu ? (
          <p className="muted small">Create a bottom-up perspective first.</p>
        ) : (
          <>
            <p className="muted small">How should the rationale explain why your groups belong together?</p>
            <Choice
              options={RATIONALE_STRATEGIES}
              value={r.strategy}
              onChange={(s: RationaleStrategy) => setR({ strategy: s })}
              disabled={!!busy}
            />
            <div className="row">
              <button className="primary" disabled={!r.strategy || !!busy} onClick={genRationale}>
                ✦ {r.text ? "New rationale" : "Write rationale"}
              </button>
              <Status busy={busy} error={error} />
            </div>
            {r.text && (
              <div className={`rationale ${r.confirmed ? "confirmed" : ""}`}>
                <p>{r.text}</p>
                <div className="row">
                  {r.confirmed ? (
                    <span className="badge ok">✓ accepted — slide composed</span>
                  ) : (
                    <>
                      <button className="primary" onClick={accept}>
                        ✓ Accept &amp; make slide
                      </button>
                      <button onClick={genRationale} disabled={!!busy}>
                        ↻ Regenerate
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}
            {slide3 && <img className="slide-preview narrow" src={svgDataUri(slide3.svg)} alt={slide3.label} />}
          </>
        )}
      </section>
    </div>
  );
}
