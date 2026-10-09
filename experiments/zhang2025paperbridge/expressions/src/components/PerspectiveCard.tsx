import type { Paper, Perspective } from "../../shared/types.ts";

export default function PerspectiveCard({ p, papers, compact }: { p: Perspective; papers: Paper[]; compact?: boolean }) {
  const byId = new Map(papers.map((x) => [x.id, x]));
  return (
    <div className="perspective-card">
      <h4>{p.title}</h4>
      <p className="one-liner">{p.oneLiner}</p>
      {!compact && <p className="small">{p.narrative}</p>}
      <div className="theme-row">
        {p.themes.map((t, i) => (
          <div key={i} className="theme-pill" title={t.paperIds.map((id) => byId.get(id)?.title ?? id).join("\n")}>
            <strong>{t.name}</strong>
            {!compact && <span className="small muted">{t.description}</span>}
            <span className="small muted">{t.paperIds.length} papers</span>
          </div>
        ))}
      </div>
      {!compact && p.futureDirections.length > 0 && (
        <ul className="small future">
          {p.futureDirections.map((f, i) => (
            <li key={i}>{f}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
