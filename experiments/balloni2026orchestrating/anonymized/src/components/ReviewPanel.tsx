import { svgUrl } from "../api";
import type { Session } from "../types";

/** P2.7 human evaluate (r18: accept/reject) and P2.8 human modify ("Edit again" loops back to the gallery). */
export function ReviewPanel({ session, onVerdict, onEditAgain }: { session: Session; onVerdict: (v: "accept" | "reject") => void; onEditAgain: () => void }) {
  const pe = session.pendingEdit!;
  const reviewed = session.stage === "reviewed";
  return (
    <section className="panel">
      <h2>3 · Review edit</h2>
      <p className="muted">“{pe.instruction}”</p>
      {pe.imageIds.map((id) => (
        <div key={id} className="ba">
          <small>{id}</small>
          <div className="ba-row">
            <figure>
              <img src={svgUrl(pe.before[id])} alt="before" />
              <figcaption>before</figcaption>
            </figure>
            <figure>
              <img src={svgUrl(pe.after[id])} alt="after" />
              <figcaption>after</figcaption>
            </figure>
          </div>
        </div>
      ))}
      <details>
        <summary>Composite sent to the editor (with mask)</summary>
        <img className="composite" src={pe.compositePng} alt="composite" />
      </details>
      {!reviewed ? (
        <div className="row">
          <button className="primary" onClick={() => onVerdict("accept")}>Accept</button>
          <button onClick={() => onVerdict("reject")}>Reject (revert)</button>
        </div>
      ) : (
        <>
          <p className={session.verdict === "accept" ? "ok" : "muted"}>
            {session.verdict === "accept" ? "Accepted — gallery updated." : "Rejected — previous versions restored."}
          </p>
          <button className="primary wide" onClick={onEditAgain}>Edit again</button>
        </>
      )}
    </section>
  );
}
