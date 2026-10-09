import { CropItem, cropUrl } from "../api";

interface Props {
  items: CropItem[];
  size?: number;
  /** visual state per crop */
  mark?: (c: CropItem) => "none" | "active" | "removed" | "reserved";
  onClick?: (c: CropItem) => void;
  showScore?: boolean;
  empty?: string;
  maxHeight?: number;
}

/** A gallery of image crops — the visual rendering of every `(…: … visual)*` collection. */
export default function CropGrid({ items, size = 64, mark, onClick, showScore, empty, maxHeight }: Props) {
  if (!items.length) return <div className="muted small">{empty ?? "No images."}</div>;
  return (
    <div className="crop-grid" style={{ maxHeight, gridTemplateColumns: `repeat(auto-fill, minmax(${size}px, 1fr))` }}>
      {items.map((c) => {
        const m = mark ? mark(c) : "none";
        return (
          <button
            key={c.id}
            className={`crop ${m}`}
            style={{ height: size }}
            onClick={onClick ? () => onClick(c) : undefined}
            title={`crop ${c.id} · ${c.image}${c.score !== undefined ? ` · ${c.score.toFixed(3)}` : ""}`}
            disabled={!onClick}
          >
            <img src={cropUrl(c.id)} loading="lazy" alt={`crop ${c.id}`} />
            {showScore && c.score !== undefined && <span className="score">{c.score.toFixed(2)}</span>}
            {m === "reserved" && <span className="badge">hard</span>}
            {m === "removed" && <span className="badge red">removed</span>}
          </button>
        );
      })}
    </div>
  );
}
