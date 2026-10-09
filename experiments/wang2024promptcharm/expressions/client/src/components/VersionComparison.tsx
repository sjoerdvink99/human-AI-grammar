// Process 9: tool_1 extract (comparison_images, comparison_prompts, comparison_explanations)
// → tool_1 compose (version_comparison_view): side-by-side columns.
import { svgUrl } from "../api.ts";
import { splitSegments } from "../../../shared/prompt.ts";
import type { VersionRecord } from "../../../shared/types.ts";
import { SaliencyView } from "./SaliencyView.tsx";

interface Props {
  records: VersionRecord[];
  indexOf: (id: string) => number;
  onClose: () => void;
}

export function VersionComparison({ records, indexOf, onClose }: Props) {
  const sorted = [...records].sort((a, b) => a.createdAt - b.createdAt);
  const comparisonImages = sorted.map((r) => r.svg);
  const comparisonPrompts = sorted.map((r) => r.prompt);
  const base = new Set(splitSegments(comparisonPrompts[0]).map((s) => s.toLowerCase()));

  return (
    <div className="modal" role="dialog" aria-label="Version comparison" onClick={onClose}>
      <div className="modal-body" onClick={(e) => e.stopPropagation()}>
        <div className="row spread">
          <h2>Compare versions</h2>
          <button onClick={onClose}>Close</button>
        </div>
        <div className="compare-grid" style={{ gridTemplateColumns: `repeat(${sorted.length}, minmax(0, 1fr))` }}>
          {sorted.map((r, i) => {
            const segs = splitSegments(comparisonPrompts[i]);
            const own = new Set(segs.map((s) => s.toLowerCase()));
            const removed = i === 0 ? [] : [...base].filter((s) => !own.has(s));
            return (
              <div key={r.id} className="compare-col">
                <h3>#{indexOf(r.id)} <span className="badge">{r.kind}</span></h3>
                <img src={svgUrl(comparisonImages[i])} alt={r.prompt} />
                <p className="compare-prompt">
                  {segs.map((s, k) => (
                    <span key={k} className={i > 0 && !base.has(s.toLowerCase()) ? "added" : ""}>{s}{k < segs.length - 1 ? ", " : ""}</span>
                  ))}
                  {removed.map((s) => <span key={s} className="removed"> {s}</span>)}
                </p>
                {r.attentionFactors && (
                  <p className="hint">factors: {Object.entries(r.attentionFactors).map(([t, f]) => `${r.crossAttention.tokens[Number(t)]?.text} ${f.toFixed(1)}×`).join(", ")}</p>
                )}
                {r.inpaintingPrompt && <p className="hint">inpainted: {r.inpaintingPrompt}</p>}
                <SaliencyView record={r} compact />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
