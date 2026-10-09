// Process 6: (r4) → [human specify] r19 format → [tool_1 translate] → (r20 image)
import { useState } from "react";
import { EXPORT_FORMATS, type ExportFormat } from "../../shared/types";
import { renderGraphImage } from "../GraphView";
import type { Shared } from "../App";
import { ImagePreview } from "./ImagePreview";

export function ExportPanel({ s }: { s: Shared }) {
  const [format, setFormat] = useState<ExportFormat>("png"); // r19
  const [image, setImage] = useState<string | null>(null); // r20

  return (
    <section className="panel">
      <h3>Export map as image</h3>
      <div className="row">
        <div className="segmented small" role="radiogroup" aria-label="Export format">
          {EXPORT_FORMATS.map((f) => (
            <button key={f} role="radio" aria-checked={format === f} className={format === f ? "on" : ""} onClick={() => setFormat(f)}>
              {f.toUpperCase()}
            </button>
          ))}
        </div>
        <button disabled={!!s.busy} onClick={() => s.run("Rendering image", () => setImage(renderGraphImage(s.graph, format)))}>
          Export
        </button>
      </div>
      {image && <ImagePreview src={image} filename={`idea-map.${format}`} title="Whole map" onClose={() => setImage(null)} />}
    </section>
  );
}
