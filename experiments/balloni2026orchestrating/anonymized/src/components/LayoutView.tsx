import { useState } from "react";
import { svgUrl } from "../api";
import type { Session } from "../types";

const COLORS = ["#e6194b", "#3cb44b", "#4363d8", "#f58231", "#911eb4", "#42d4f4", "#f032e6", "#9a6324", "#469990", "#808000"];

/** Process 3: (r3_2)* -> [model_5 translate] -> (r19: spatial layout), drawn as boxes. */
export function LayoutView({ session, onExtract }: { session: Session; onExtract: () => void }) {
  const [showImage, setShowImage] = useState(true);
  return (
    <div>
      <div className="row">
        <button className="primary" disabled={session.layoutBusy} onClick={onExtract}>
          {session.layoutBusy ? (
            <>
              <span className="spin" /> Extracting…
            </>
          ) : session.layout ? (
            "Re-extract layout from current images"
          ) : (
            "Extract layout"
          )}
        </button>
        <label className="check-label">
          <input type="checkbox" checked={showImage} onChange={(e) => setShowImage(e.target.checked)} /> show image under boxes
        </label>
      </div>
      {session.layoutError && <div className="error">{session.layoutError}</div>}
      {session.layout && (
        <div className="grid">
          {session.layout.images.map((li) => {
            const img = session.images.find((i) => i.id === li.imageId);
            return (
              <div key={li.imageId} className="card">
                <div className="layout-box">
                  {showImage && img && <img src={svgUrl(img.svg)} alt="" style={{ opacity: 0.45 }} />}
                  {li.objects.map((o, k) => (
                    <div
                      key={k}
                      className="lbox"
                      style={{ left: `${o.x * 100}%`, top: `${o.y * 100}%`, width: `${o.w * 100}%`, height: `${o.h * 100}%`, borderColor: COLORS[k % COLORS.length] }}
                    >
                      <span style={{ background: COLORS[k % COLORS.length] }}>{o.label}</span>
                    </div>
                  ))}
                </div>
                <div className="meta">
                  <strong>{li.imageId}</strong>
                  <span className="muted">{li.objects.length} objects</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {session.layout && (
        <details>
          <summary>Layout JSON</summary>
          <pre>{JSON.stringify(session.layout, null, 2)}</pre>
        </details>
      )}
    </div>
  );
}
