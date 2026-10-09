// P3 tool_6 select: r13_2 + r15 -> r16* (the snippets and papers under the focused cluster).
import type { ClusterNode, Exploration } from "../../shared/types.ts";
import { collectLeaves } from "../lib/outline.ts";

export function ClusterDetail({ x, node }: { x: Exploration; node: ClusterNode }) {
  const records = collectLeaves(node).map((id) => x.snippets[id]); // r16
  return (
    <div className="detail">
      <h4>{node.label ?? "Snippet"}</h4>
      {node.summary && <p className="summary">{node.summary}</p>}
      <ul>
        {records.map((s) => {
          const about = x.papers[s.paperId];
          const from = x.papers[s.sourcePaperId];
          return (
            <li key={s.id}>
              <p>{s.text}</p>
              <div className="cite muted">
                {s.kind === "citation-context" ? (
                  <>
                    about <b>{about?.title ?? "?"}</b>
                    {about?.year ? ` (${about.year})` : ""} · written in <i>{from?.title ?? "?"}</i>
                  </>
                ) : (
                  <>
                    abstract of <b>{about?.title ?? "?"}</b>
                    {about?.year ? ` (${about.year})` : ""}
                  </>
                )}
                {x.scores[s.paperId] != null && <span className="score"> · relevance {x.scores[s.paperId].toFixed(2)}</span>}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
