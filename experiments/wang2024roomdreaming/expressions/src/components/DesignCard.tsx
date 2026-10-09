import type { Design } from "../../shared/types.ts";
import { svgToDataUrl } from "../api.ts";

interface Props {
  design: Design;
  sel?: { liked: boolean; bookmarked: boolean };
  onToggle: (k: "liked" | "bookmarked") => void;
  onRetry: () => void;
  onZoom: () => void;
}

/** One design with the [human select] controls (like / bookmark). */
export default function DesignCard({ design: d, sel, onToggle, onRetry, onZoom }: Props) {
  return (
    <div className={`card ${sel?.liked || sel?.bookmarked ? "selected" : ""}`}>
      <div className="thumb">
        {d.status === "pending" && (
          <div className="placeholder">
            <span className="spinner" />
            <span>Generating…</span>
          </div>
        )}
        {d.status === "error" && (
          <div className="placeholder err">
            <span>Generation failed</span>
            <small>{d.error}</small>
            <button className="ghost small" onClick={onRetry}>
              Regenerate
            </button>
          </div>
        )}
        {d.status === "done" && d.svg && <img src={svgToDataUrl(d.svg)} alt={d.prompt.direction} onClick={onZoom} />}
      </div>
      <div className="card-body">
        <p className="direction">{d.prompt.direction}</p>
        <div className="row">
          <button
            className={`icon like ${sel?.liked ? "on" : ""}`}
            disabled={d.status !== "done"}
            onClick={() => onToggle("liked")}
            title="Like — adds this prompt to your preferences"
          >
            ♥
          </button>
          <button
            className={`icon bm ${sel?.bookmarked ? "on" : ""}`}
            disabled={d.status !== "done"}
            onClick={() => onToggle("bookmarked")}
            title="Bookmark — save and add to your preferences"
          >
            ★
          </button>
          {d.status === "done" && (
            <button className="ghost small" onClick={onRetry} title="Generate this prompt again">
              ↻
            </button>
          )}
          <details>
            <summary>prompt</summary>
            <p className="small muted">{d.prompt.text}</p>
          </details>
        </div>
      </div>
    </div>
  );
}
