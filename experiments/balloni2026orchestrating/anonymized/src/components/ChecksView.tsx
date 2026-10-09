import type { QuestionGraph, Session } from "../types";

/** r4* requirements, r5* question graphs (as indented trees) and r6* answers as a matrix. */
export function ChecksView({ session }: { session: Session }) {
  const imgs = session.images;
  return (
    <div className="checks">
      <table>
        <thead>
          <tr>
            <th>Requirement / question</th>
            {imgs.map((i) => (
              <th key={i.id}>{i.id}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {session.questionGraphs.map((g, gi) => (
            <Graph key={gi} g={g} session={session} />
          ))}
          <tr className="total">
            <td>Score (tool_1)</td>
            {imgs.map((i) => (
              <td key={i.id}>{session.scores[i.id] !== undefined ? `${Math.round(session.scores[i.id] * 100)}%` : "…"}</td>
            ))}
          </tr>
        </tbody>
      </table>
      <p className="muted">
        A child question counts as passed only if its parent passed (greyed answers were overridden by a failed parent).
      </p>
    </div>
  );
}

function depth(g: QuestionGraph, id: string): number {
  const n = g.nodes.find((x) => x.id === id);
  return n?.parent ? 1 + depth(g, n.parent) : 0;
}

function Graph({ g, session }: { g: QuestionGraph; session: Session }) {
  const parentFailed = (imgId: string, id: string): boolean => {
    const n = g.nodes.find((x) => x.id === id);
    if (!n?.parent) return false;
    return session.answers[imgId]?.[n.parent] !== "yes" || parentFailed(imgId, n.parent);
  };
  return (
    <>
      <tr className="req">
        <td colSpan={session.images.length + 1}>{g.requirement}</td>
      </tr>
      {g.nodes.map((n) => (
        <tr key={n.id}>
          <td style={{ paddingLeft: 12 + depth(g, n.id) * 18 }}>
            {n.parent ? "└ " : ""}
            {n.question}
          </td>
          {session.images.map((img) => {
            const a = session.answers[img.id]?.[n.id];
            const over = a === "yes" && parentFailed(img.id, n.id);
            return (
              <td key={img.id} className={`ans ${a ?? ""} ${over ? "over" : ""}`}>
                {a ?? "…"}
              </td>
            );
          })}
        </tr>
      ))}
    </>
  );
}
