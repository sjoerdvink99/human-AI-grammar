import type { DataProfile } from "../../../shared/types";

const TYPE_ICON = { quantitative: "#", nominal: "Aa", temporal: "◷" } as const;

/** r1: the dataset profile, shown as a compact column list. */
export function ProfileView({ r1 }: { r1: DataProfile }) {
  return (
    <ul className="profile">
      {r1.columns.map((c) => (
        <li key={c.name} title={JSON.stringify(c, null, 1)}>
          <span className={`type type-${c.type}`}>{TYPE_ICON[c.type]}</span>
          <span className="col-name">{c.name}</span>
          <span className="muted small">
            {c.type === "quantitative" ? `${c.min}–${c.max}, μ ${c.mean}` : c.type === "temporal" ? `${c.min} → ${c.max}` : `${c.distinct} values`}
          </span>
        </li>
      ))}
    </ul>
  );
}
