import type { BrowserItem } from "../../../shared/types";
import { imageMetadata } from "../../../shared/tools/semanticZoom";

/** image_detail_view_1: hover tooltip with prompt and generation hyper-parameters (process 6). */
export function ImageTooltip({ item, x, y }: { item: BrowserItem; x: number; y: number }) {
  const m = imageMetadata(item); // [tool extract] inspected_image -> image_metadata
  const left = Math.min(x + 16, window.innerWidth - 340);
  const top = Math.min(y + 16, window.innerHeight - 260);
  return (
    <div className="tooltip" style={{ left, top }}>
      <img src={item.url} alt="" />
      <div>
        <div className={`badge ${item.kind}`}>{m.source}</div>
        <p>{m.prompt}</p>
        <table>
          <tbody>
            <tr><th>Guidance scale</th><td>{m.guidanceScale}</td></tr>
            <tr><th>Seed</th><td>{m.seed}</td></tr>
            <tr><th>Steps</th><td>{m.steps}</td></tr>
            <tr><th>Sampler</th><td>{m.sampler}</td></tr>
            {m.similarity !== undefined && <tr><th>Similarity</th><td>{m.similarity.toFixed(3)}</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
