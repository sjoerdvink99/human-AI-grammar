import { cropUrl, type Crop } from "../api";

export interface CropGridProps {
  crops: Crop[];
  selected?: Set<string>;
  onToggle?: (id: string) => void;
  /** small caption under each tile */
  note?: (c: Crop) => React.ReactNode;
  dim?: (c: Crop) => boolean;
  size?: number;
  empty?: string;
}

/** A gallery of crops (any `artifact visual*` in the design), with optional click-selection. */
export default function CropGrid({ crops, selected, onToggle, note, dim, size = 96, empty = "No images." }: CropGridProps) {
  if (!crops.length) return <p className="muted">{empty}</p>;
  return (
    <div className="grid" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${size}px, 1fr))` }}>
      {crops.map((c) => (
        <figure
          key={c.id}
          className={`tile ${selected?.has(c.id) ? "sel" : ""} ${dim?.(c) ? "dim" : ""} ${onToggle ? "clickable" : ""}`}
          onClick={() => onToggle?.(c.id)}
          title={c.caption}
        >
          <img src={cropUrl(c)} alt={c.caption} style={{ height: size }} loading="lazy" />
          {note && <figcaption>{note(c)}</figcaption>}
        </figure>
      ))}
    </div>
  );
}
