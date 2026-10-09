// (completed_mandalas_1: artifact visual)* with the human selections of processes 3 and 4.
import { useState } from "react";
import type { CompletedMandala, Layer } from "../types";

interface Props {
  completions: CompletedMandala[];
  /** Process 3 [human select]: completion_choice */
  onProject: (index: number) => void;
  /** Process 4 [human select]: layer_choice (completion + point clicked on it) */
  onPickLayer: (index: number, x: number, y: number) => void;
  layers: { completion: number; layers: Layer[]; selected: number | null } | null;
  chosen: number | null;
  busy: boolean;
}

export function Gallery({ completions, onProject, onPickLayer, layers, chosen, busy }: Props) {
  const [layerMode, setLayerMode] = useState(false);

  return (
    <section className="panel">
      <h2>
        completed_mandalas <span className="tag">processes 3 &amp; 4</span>
      </h2>
      <div className="row">
        <label className="toggle">
          <input type="checkbox" checked={layerMode} onChange={(e) => setLayerMode(e.target.checked)} />
          Layer mode: click a region of a completion to project only that layer
        </label>
      </div>
      <div className="gallery">
        {completions.map((c, i) => (
          <div key={i} className={"card" + (chosen === i ? " chosen" : "")}>
            <img
              src={c.image}
              alt={`completion ${i + 1}`}
              className={layerMode ? "pick" : ""}
              onClick={(e) => {
                if (!layerMode) return onProject(i);
                const r = (e.target as HTMLImageElement).getBoundingClientRect();
                onPickLayer(i, ((e.clientX - r.left) / r.width) * 512, ((e.clientY - r.top) / r.height) * 512);
              }}
            />
            <div className="row">
              {c.palette.colors.map((h) => (
                <span key={h} className="chip" style={{ background: h }} title={h} />
              ))}
              <span className="muted small">score {c.palette.score}</span>
              <button disabled={busy} onClick={() => onProject(i)}>Project</button>
            </div>
          </div>
        ))}
      </div>
      {layers && (
        <>
          <h3>
            layers of completion {layers.completion + 1}{" "}
            <span className="muted">({layers.layers.length}, inner → outer)</span>
          </h3>
          {layers.selected === null && <p className="error small">That point is not inside a newly coloured segment.</p>}
          <div className="layers">
            {layers.layers.map((l, i) => (
              <figure key={l.segment_id} className={i === layers.selected ? "chosen" : ""}>
                <img src={l.image} alt={`layer ${i}`} />
                <figcaption>
                  <span className="chip" style={{ background: l.color }} /> seg {l.segment_id}
                </figcaption>
              </figure>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
