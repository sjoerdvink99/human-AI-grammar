/**
 * r16 gallery (all versions kept for comparison).
 *  P10: [human select] -> r19, then [tool_1 translate] -> r3_2 via "Bring to canvas"
 */
import type { Rendering } from "../state";
import { svgDataUrl } from "../tools/translate";

const VERSION_LABEL: Record<Rendering["version"], string> = {
  r16_1: "from canvas",
  r16_2: "region",
  r16_3: "with prompt",
};

interface Props {
  renderings: Rendering[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onBringToCanvas: (r: Rendering) => void;
  onRegenerate: (r: Rendering) => void;
  onRemove: (id: string) => void;
}

export default function RenderingsPanel(p: Props) {
  const sel = p.renderings.find((r) => r.id === p.selectedId) ?? null;
  return (
    <section className="panel grow">
      <h2>Renderings</h2>
      {p.renderings.length === 0 && <p className="hint">Renderings appear here. Nothing changes on the canvas until you bring one back.</p>}
      <div className="renderings">
        {p.renderings.map((r) => (
          <button
            key={r.id}
            className={`rendering ${p.selectedId === r.id ? "on" : ""} ${r.status}`}
            onClick={() => r.status === "done" && p.onSelect(p.selectedId === r.id ? null : r.id)}
            title={r.label}
          >
            {r.status === "done" && r.svg && <img src={svgDataUrl(r.svg)} alt={r.label} />}
            {r.status === "pending" && <div className="spinner" aria-label="rendering" />}
            {r.status === "error" && <div className="err-tile">{r.error}</div>}
            <span className="badge">{VERSION_LABEL[r.version]}</span>
          </button>
        ))}
      </div>

      {sel && (
        <div className="rendering-detail">
          <img className="big" src={svgDataUrl(sel.svg!)} alt={sel.label} />
          <p className="hint">
            {VERSION_LABEL[sel.version]} · {sel.label}
            {sel.durationMs ? ` · ${(sel.durationMs / 1000).toFixed(0)} s` : ""}
          </p>
          <div className="row">
            <button className="primary" onClick={() => p.onBringToCanvas(sel)}>
              Bring to canvas
            </button>
            {sel.request.body != null && <button onClick={() => p.onRegenerate(sel)}>Regenerate</button>}
            <button className="ghost" onClick={() => p.onRemove(sel.id)}>
              Discard
            </button>
          </div>
          {sel.inputs.length > 0 && (
            <details>
              <summary>Inputs the model saw</summary>
              <div className="maps">
                {sel.inputs.map((m) => (
                  <figure key={m.id}>
                    <img src={m.src} alt={m.name} />
                    <figcaption>
                      {m.id} · {m.name}
                    </figcaption>
                  </figure>
                ))}
              </div>
            </details>
          )}
        </div>
      )}
      {p.renderings.some((r) => r.status === "error") && (
        <div className="row">
          {p.renderings
            .filter((r) => r.status === "error")
            .slice(0, 1)
            .map((r) => (
              <button key={r.id} onClick={() => p.onRegenerate(r)}>
                Retry failed rendering
              </button>
            ))}
        </div>
      )}
    </section>
  );
}
