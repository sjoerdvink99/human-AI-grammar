// Earlier rounds of the loop (versions of r3, r7, r8, r9), for comparing and restoring.
import type { Round } from "../../shared/types.ts";

const ORIGIN = { 1: "from description", 2: "spec edited", 3: "reference feedback" } as const;

export function History({
  rounds,
  currentId,
  compareId,
  onRestore,
  onCompare,
  disabled,
}: {
  rounds: Round[];
  currentId: number | null;
  compareId: number | null;
  onRestore: (r: Round) => void;
  onCompare: (id: number | null) => void;
  disabled: boolean;
}) {
  return (
    <div className="card">
      <h2>Versions</h2>
      <div className="history">
        {[...rounds].reverse().map((r) => (
          <div key={r.id} className={`hist ${r.id === currentId ? "current" : ""}`}>
            <img src={r.rendering.visualUrl} alt="" />
            <div className="hist-body">
              <div>
                <b>v{r.id}</b> {r.spec.name} <span className="muted">· {ORIGIN[r.process]}</span>
              </div>
              <audio controls src={r.rendering.audioUrl} preload="none" />
              {r.id !== currentId && (
                <div className="row">
                  <button className="ghost small" disabled={disabled} onClick={() => onRestore(r)}>
                    Restore
                  </button>
                  <button className="ghost small" onClick={() => onCompare(compareId === r.id ? null : r.id)}>
                    {compareId === r.id ? "Hide A/B" : "A/B with current"}
                  </button>
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
