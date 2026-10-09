// Process 6 — Compare automobile images on a 2-D similarity canvas.
import { useState } from "react";
import type { ComparisonMode, LayoutPoint } from "../../../shared/types";
import { ALL_VISUAL_AXES, axisIndicesForMode } from "../../../shared/axes";
import type { Ctx } from "../App";
import { api, imgUrl } from "../api";

const MODES: { key: ComparisonMode; label: string }[] = [
  { key: "general", label: "General" },
  { key: "shape", label: "Shape" },
  { key: "color", label: "Color" },
  { key: "texture", label: "Texture" },
];

interface CompareResult {
  mode: ComparisonMode;
  layout: LayoutPoint[];
  embeddings: Record<string, number[]>;
}

export default function CompareView({ ctx }: { ctx: Ctx }) {
  const { state, run, busy } = ctx;
  const [mode, setMode] = useState<ComparisonMode | null>(null); // comparison_mode
  const [result, setResult] = useState<CompareResult | null>(null); // comparison_layout
  const [inspected, setInspected] = useState<string | null>(null); // inspected_image

  const count = new Set([...state.recommendedImageIds, ...state.generatedImageIds]).size;
  const pick = async (m: ComparisonMode) => {
    setMode(m);
    const r = await run(`model_6 embedding ${count} images, tool_3 projecting (${m})…`, () => api<CompareResult>("/api/compare", { mode: m }));
    if (r) setResult(r);
  };

  const img = inspected ? state.images.find((i) => i.id === inspected) : undefined;
  const axes = result ? axisIndicesForMode(result.mode).map((i) => ALL_VISUAL_AXES[i]) : [];

  return (
    <div className="compare">
      <div className="compare-main">
        <div className="row">
          <span>Similarity:</span>
          {MODES.map((m) => (
            <button key={m.key} className={mode === m.key ? "seg active" : "seg"} disabled={!!busy || count < 2} onClick={() => pick(m.key)}>
              {m.label}
            </button>
          ))}
          <span className="muted small">
            {count} images ({state.recommendedImageIds.length} recommended, {state.generatedImageIds.length} generated)
          </span>
        </div>
        {count < 2 && <p className="warn">Find reference cars and generate designs in “Ideate” first.</p>}
        <div className="canvas">
          {!result && <div className="canvas-empty muted">Choose a similarity type to arrange the images.</div>}
          <div className="canvas-inner">
          {result?.layout.map((p) => {
            const im = state.images.find((i) => i.id === p.imageId);
            return (
              <div
                key={p.imageId}
                className={`dot ${im?.kind} ${inspected === p.imageId ? "on" : ""}`}
                style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}
                onClick={() => setInspected(p.imageId)}
                title={im?.name}
              >
                <img src={imgUrl(p.imageId)} alt={im?.name} />
              </div>
            );
          })}
          </div>
        </div>
        <div className="legend">
          <span className="lg recommended">recommended reference</span>
          <span className="lg generated">generated design</span>
          <span className="muted">nearby = similar in {result?.mode ?? "…"}</span>
        </div>
      </div>
      <aside className="panel">
        <h3>Inspect</h3>
        {!img ? (
          <p className="muted">Click an image on the canvas.</p>
        ) : (
          <>
            <img className="inspect-img" src={imgUrl(img.id)} alt={img.name} />
            <h4>{img.name}</h4>
            <p className="muted small">{img.kind === "generated" ? `Generated in round ${img.round}` : "Existing car model"}</p>
            {img.prompt && <p className="small">“{img.prompt}”</p>}
            {result?.embeddings[img.id] && (
              <div className="bars">
                {axes.map((a, i) => (
                  <div key={a} className="bar-row">
                    <span>{a.replace(/_/g, " ")}</span>
                    <div className="bar">
                      <div style={{ width: `${result.embeddings[img.id][i] * 100}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </aside>
    </div>
  );
}
