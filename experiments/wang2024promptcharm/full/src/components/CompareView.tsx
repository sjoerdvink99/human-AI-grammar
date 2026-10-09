// Process 9: tool_1 extract (comparison images, prompts, explanations) and tool_1 compose (version_comparison_view).
import type { VersionRecord } from "../../shared/types";
import { svgUrl } from "../lib/api";
import { explanationSource } from "../lib/pipeline";
import { SaliencyView } from "./SaliencyView";

export function CompareView({ versions, selected, onClose }: { versions: VersionRecord[]; selected: string[]; onClose: () => void }) {
  const chosen = selected.map((id) => versions.find((v) => v.id === id)).filter(Boolean) as VersionRecord[];
  chosen.sort((a, b) => a.index - b.index);
  return (
    <div className="modal" onClick={onClose}>
      <div className="modal-body" onClick={(e) => e.stopPropagation()}>
        <div className="row between">
          <h2>Compare versions</h2>
          <button className="link" onClick={onClose}>close</button>
        </div>
        <div className="compare" style={{ gridTemplateColumns: `repeat(${Math.min(chosen.length, 4)}, minmax(0, 1fr))` }}>
          {chosen.map((v) => {
            const src = explanationSource(versions, v);
            return (
              <div key={v.id} className="compare-col">
                <div className="label">#{v.index} · {v.kind} · {new Date(v.createdAt).toLocaleTimeString()}</div>
                <img src={svgUrl(v.svg)} alt={`version ${v.index}`} />
                <div className="label">Prompt</div>
                <div className="prompt-text">{v.prompt}</div>
                {v.attentionFactors && Object.keys(v.attentionFactors).length > 0 && (
                  <div className="muted">
                    attention: {Object.entries(v.attentionFactors).map(([i, f]) => `${v.tokens[Number(i)]} ×${f}`).join(", ")}
                  </div>
                )}
                {v.inpaintingMask && <div className="muted">inpainted{v.inpaintingPrompt ? `: “${v.inpaintingPrompt}”` : " (removal)"}</div>}
                <div className="label">Token attention {src && src.id !== v.id ? `(from #${src.index})` : ""}</div>
                {src?.tokenSaliency ? <SaliencyView tokens={src.tokens} saliency={src.tokenSaliency} compact /> : <div className="muted">No explanation available.</div>}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
