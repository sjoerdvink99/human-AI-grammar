import type { Round } from "../App.tsx";

interface Props {
  rounds: Round[];
  currentId: number | null;
  onRestore: (r: Round) => void;
}

/** Earlier rounds of the loops, kept so they can be compared and reverted. */
export function History({ rounds, currentId, onRestore }: Props) {
  if (!rounds.length) return null;
  return (
    <div className="history">
      {rounds.map((r) => (
        <button key={r.id} className={`round ${r.id === currentId ? "current" : ""}`} onClick={() => onRestore(r)} title="Restore this round">
          <img src={r.png} alt="" />
          <span>#{r.id} {r.label}</span>
          <small>{r.params.primitives.length} prim.</small>
        </button>
      ))}
    </div>
  );
}
