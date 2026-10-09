// Shows the representations that share the current state with the stage's main artifact (`a + b`).
import type { Session } from "../../shared/schemas";

export function ContextPanel({ s, stage }: { s: Session; stage: number }) {
  if (stage === 8) return null; // final state holds only r14
  return (
    <aside className="context">
      <div className="ctx-block">
        <div className="rep">r1 · image</div>
        {s.imageUrl ? <img src={s.imageUrl} alt="Uploaded image" /> : <div className="placeholder">No image yet</div>}
      </div>
      {stage > 0 && (
        <div className="ctx-block">
          <div className="rep">r2 · task</div>
          <p>{s.task}</p>
        </div>
      )}
      {stage >= 2 && stage <= 4 && (
        <div className="ctx-block">
          <div className="rep">r4 · elements</div>
          <ul>{s.elements.map((e) => <li key={e.id}><span className="pill">{e.id}</span> {e.name}</li>)}</ul>
        </div>
      )}
      {stage >= 3 && stage <= 4 && (
        <div className="ctx-block">
          <div className="rep">r5 · facts</div>
          <ul>{s.facts.map((f) => <li key={f.id}><span className="pill">{f.id}</span> {f.statement}</li>)}</ul>
        </div>
      )}
      {stage >= 4 && (
        <div className="ctx-block">
          <div className="rep">r6 · insights</div>
          <ul>{s.insights.map((i) => <li key={i.id}><span className="pill">{i.id}</span> {i.insight}</li>)}</ul>
        </div>
      )}
      {stage === 5 && (
        <div className="ctx-block">
          <div className="rep">r7 · drafts</div>
          {s.drafts.map((d) => <p key={d.id}><span className="pill">{d.id}</span> <b>{d.title}</b><br />{d.text}</p>)}
        </div>
      )}
    </aside>
  );
}
