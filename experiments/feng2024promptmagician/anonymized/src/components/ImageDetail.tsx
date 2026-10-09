import { svgUrl } from "../api";
import { phrases } from "../shared/tools";
import type { ImageDetail } from "../shared/types";

interface Props {
  detail: ImageDetail; // r36
  onClose: () => void;
  onKeep: () => void; // process 8: [human select] r5* → r40
  kept: boolean;
  onKeyword: (k: string) => void;
}

/** r37 — [tool translate] of the image record into a detail view. */
export default function ImageDetailView({ detail, onClose, onKeep, kept, onKeyword }: Props) {
  const r = detail.request;
  return (
    <div className="modal" onClick={onClose}>
      <div className="dialog" onClick={(e) => e.stopPropagation()}>
        <img className="big" src={svgUrl(detail.svg)} alt={r.prompt} />
        <div className="info">
          <button className="close" onClick={onClose}>
            ×
          </button>
          <h2>Image {detail.imageId.replace("img", "#")}</h2>
          <div className="chips">
            {phrases(r.prompt).map((k) => (
              <span key={k} className="chip" onClick={() => { onKeyword(k); onClose(); }} title="Highlight images with this keyword">
                {k}
              </span>
            ))}
          </div>
          <dl>
            <dt>Relevance to prompt</dt>
            <dd>
              <span className="meter">
                <span style={{ width: `${detail.relevance * 100}%` }} />
              </span>{" "}
              {detail.relevance.toFixed(2)}
            </dd>
            <dt>Cluster</dt>
            <dd>{detail.clusterLabel}</dd>
            <dt>Parameters</dt>
            <dd>
              style {r.style} · detail {r.detail} · palette {r.palette} · seed {r.seed}
            </dd>
            <dt>Retrieved from</dt>
            <dd className="small">
              {r.sourceRowId} — “{r.sourcePrompt}” (similarity {r.similarity.toFixed(2)})
            </dd>
            <dt>Strongest concepts (embedding)</dt>
            <dd>
              {detail.topAxes.map((a) => (
                <div key={a.axis} className="axis">
                  <span>{a.axis}</span>
                  <span className="meter">
                    <span style={{ width: `${(a.value / 9) * 100}%` }} />
                  </span>
                </div>
              ))}
            </dd>
          </dl>
          <button className="primary" onClick={onKeep} disabled={kept}>
            {kept ? "★ Kept" : "☆ Keep this image"}
          </button>
        </div>
      </div>
    </div>
  );
}
