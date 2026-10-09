import { svgUrl } from "../api";
import type { Session } from "../types";

/** r3* with r7* (score) and r9* (suggested prompt) next to each image; click selects (r10). */
export function Gallery({ session, selected, canSelect, onToggle }: { session: Session; selected: string[]; canSelect: boolean; onToggle: (id: string) => void }) {
  if (!session.images.length)
    return (
      <div className="grid">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="card skeleton" />
        ))}
      </div>
    );
  return (
    <div className="grid">
      {session.images.map((img) => {
        const score = session.scores[img.id];
        const isSel = selected.includes(img.id);
        return (
          <div key={img.id} className={`card ${isSel ? "selected" : ""} ${canSelect ? "selectable" : ""}`}>
            <div className="thumb" onClick={() => canSelect && onToggle(img.id)} title={canSelect ? "Click to select for editing" : ""}>
              <img src={svgUrl(img.svg)} alt={img.id} />
              {canSelect && <span className="check">{isSel ? "✓" : ""}</span>}
              {img.versions.length > 0 && <span className="badge">v{img.versions.length + 1}</span>}
            </div>
            <div className="meta">
              <strong>{img.id}</strong>
              {score !== undefined ? (
                <div className="score" title="Fraction of checks passed (computed at generation time)">
                  <div className="bar">
                    <div style={{ width: `${score * 100}%`, background: score > 0.8 ? "#2e9d5b" : score > 0.5 ? "#d49b1f" : "#c9443c" }} />
                  </div>
                  <span>{Math.round(score * 100)}%</span>
                </div>
              ) : (
                <span className="muted">checking…</span>
              )}
            </div>
            {session.feedback[img.id] && (
              <details>
                <summary>Feedback</summary>
                <pre>{session.feedback[img.id]}</pre>
              </details>
            )}
            {session.suggestedPrompts[img.id] && (
              <details>
                <summary>Suggested prompt</summary>
                <p className="suggest">{session.suggestedPrompts[img.id]}</p>
              </details>
            )}
          </div>
        );
      })}
    </div>
  );
}
