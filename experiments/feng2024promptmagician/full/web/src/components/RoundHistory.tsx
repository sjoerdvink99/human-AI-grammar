import type { RunSummary } from "../api";

/** Earlier rounds of the creation loop (prompt_1 versions), kept for comparison and reuse. */
export function RoundHistory({ runs, currentId, onOpen, onReuse }: {
  runs: RunSummary[]; currentId?: string; onOpen: (id: string) => void; onReuse: (r: RunSummary) => void;
}) {
  if (!runs.length) return null;
  return (
    <section className="panel">
      <h2>Rounds</h2>
      <ul className="rounds">
        {[...runs].reverse().map((r) => (
          <li key={r.id} className={r.id === currentId ? "current" : ""}>
            <button className="link" onClick={() => onOpen(r.id)}>#{r.round}</button>
            <span className="rp" title={r.prompt}>{r.prompt}</span>
            <span className="muted">cfg {r.generationSettings.guidanceMin}–{r.generationSettings.guidanceMax}</span>
            <button className="link" onClick={() => onReuse(r)} title="Copy this prompt and settings into the prompt panel">reuse</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
