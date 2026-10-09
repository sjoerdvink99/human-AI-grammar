import { useState } from "react";
import type { Design, Round, Selection } from "../../shared/types.ts";
import { svgToDataUrl } from "../api.ts";
import DesignCard from "./DesignCard.tsx";

interface Props {
  rounds: Round[];
  selection: Selection;
  onToggle: (id: string, key: "liked" | "bookmarked") => void;
  onRetry: (round: number, d: Design) => void;
  phase: "idle" | "expanding" | "generating";
  ready: boolean;
}

/** designs (artifact visual*) grouped by round, newest first; plus a bookmarks strip. */
export default function Gallery({ rounds, selection, onToggle, onRetry, phase, ready }: Props) {
  const [zoom, setZoom] = useState<Design | null>(null);
  const all = rounds.flatMap((r) => r.designs);
  const bookmarked = all.filter((d) => selection[d.id]?.bookmarked && d.svg);

  if (rounds.length === 0) {
    return (
      <div className="empty">
        {phase === "expanding" ? (
          <>
            <span className="spinner big" />
            <p>Expanding your brief into design directions…</p>
          </>
        ) : (
          <>
            <h2>No designs yet</h2>
            <p>{ready ? "Write your requirements, set the controls and press Generate designs." : "Start by uploading a photo of your room."}</p>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="gallery">
      {bookmarked.length > 0 && (
        <div className="bookmarks">
          <h3>★ Bookmarks</h3>
          <div className="strip">
            {bookmarked.map((d) => (
              <img key={d.id} src={svgToDataUrl(d.svg!)} alt={d.prompt.direction} title={d.prompt.direction} onClick={() => setZoom(d)} />
            ))}
          </div>
        </div>
      )}
      {phase === "expanding" && (
        <div className="round pending-round">
          <span className="spinner" /> Expanding directions for round {rounds.length + 1}…
        </div>
      )}
      {[...rounds].reverse().map((r) => (
        <div key={r.index} className="round">
          <div className="round-head">
            <h3>Round {r.index}</h3>
            <span className="muted small">
              {r.controls.style} · {r.controls.roomType} · {r.preferredPrompts.length} preferred prompt
              {r.preferredPrompts.length === 1 ? "" : "s"}
            </span>
          </div>
          {r.requirements.trim() && <div className="round-req">“{r.requirements.trim()}”</div>}
          <div className="cards">
            {r.designs.map((d) => (
              <DesignCard
                key={d.id}
                design={d}
                sel={selection[d.id]}
                onToggle={(k) => onToggle(d.id, k)}
                onRetry={() => onRetry(r.index, d)}
                onZoom={() => setZoom(d)}
              />
            ))}
          </div>
        </div>
      ))}
      {zoom && zoom.svg && (
        <div className="modal" onClick={() => setZoom(null)}>
          <div className="modal-body" onClick={(e) => e.stopPropagation()}>
            <img src={svgToDataUrl(zoom.svg)} alt={zoom.prompt.direction} />
            <p>
              <strong>Direction:</strong> {zoom.prompt.direction}
            </p>
            <p className="muted small">
              <strong>Image prompt:</strong> {zoom.prompt.text}
            </p>
            <div className="row">
              <button className={selection[zoom.id]?.liked ? "on like" : "like"} onClick={() => onToggle(zoom.id, "liked")}>
                ♥ Like
              </button>
              <button className={selection[zoom.id]?.bookmarked ? "on bm" : "bm"} onClick={() => onToggle(zoom.id, "bookmarked")}>
                ★ Bookmark
              </button>
              <button className="ghost" onClick={() => setZoom(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
