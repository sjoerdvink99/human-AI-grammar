// r19* (papers referenced by the outline). P6 [human select]: click a paper -> r20 -> open it in the reader (r1_2).
import type { Paper } from "../../shared/types.ts";

export function OutlinePapers({ papers, onOpen, openingId }: { papers: Paper[]; onOpen: (p: Paper) => void; openingId: string | null }) {
  return (
    <div className="outline-papers">
      <h3>Papers in outline <span className="badge">{papers.length}</span></h3>
      {papers.length === 0 && <p className="muted">Papers cited by your outline items appear here.</p>}
      <ul>
        {papers.map((p) => (
          <li key={p.paperId}>
            <button className="link" onClick={() => onOpen(p)} disabled={openingId != null} title="Open in reader">
              {p.title}
            </button>
            <span className="muted">
              {" "}
              {p.authors?.[0] ?? ""}
              {p.authors && p.authors.length > 1 ? " et al." : ""} {p.year ?? ""}
            </span>
            {openingId === p.paperId && <span className="muted"> opening…</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
