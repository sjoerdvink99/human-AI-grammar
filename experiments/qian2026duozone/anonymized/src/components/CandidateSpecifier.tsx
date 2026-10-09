// [human specify] r6 -> (r7: artifact spatial)*: set how many of each catalog asset go into the candidate pool.
import { assetRecords, footprintById } from "../../shared/catalog";
import type { Category } from "../../shared/types";
import { Footprint } from "./Footprint";

export function CandidateSpecifier({
  categories,
  quantities,
  onChange,
}: {
  categories: Category[];
  quantities: Record<string, number>;
  onChange: (q: Record<string, number>) => void;
}) {
  const set = (id: string, n: number) => {
    const next = { ...quantities };
    if (n <= 0) delete next[id];
    else next[id] = Math.min(8, n);
    onChange(next);
  };
  return (
    <div className="specifier">
      {categories.map((cat) => (
        <div key={cat} className="spec-group">
          <div className="spec-cat">{cat}</div>
          {assetRecords
            .filter((a) => a.category === cat)
            .map((a) => {
              const f = footprintById.get(a.assetId)!;
              const q = quantities[a.assetId] ?? 0;
              return (
                <div key={a.assetId} className={`spec-row ${q ? "on" : ""}`}>
                  <Footprint f={f} size={30} />
                  <div className="grow">
                    <div>{a.name}</div>
                    <div className="muted small">
                      {f.width}×{f.depth} cm · {a.styles.join(", ")} · {a.price}
                    </div>
                  </div>
                  <div className="stepper">
                    <button type="button" onClick={() => set(a.assetId, q - 1)} disabled={!q}>
                      −
                    </button>
                    <span>{q}</span>
                    <button type="button" onClick={() => set(a.assetId, q + 1)}>
                      +
                    </button>
                  </div>
                </div>
              );
            })}
        </div>
      ))}
    </div>
  );
}
