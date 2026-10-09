import type { Session, Stage } from "../types";

const STEPS: { stage: Stage; label: string }[] = [
  { stage: "generating", label: "model_1 generate — draw images" },
  { stage: "extracting", label: "model_2 extract — requirements" },
  { stage: "decomposing", label: "model_2 decompose — question graphs" },
  { stage: "answering", label: "model_3 evaluate — answer questions" },
  { stage: "scoring", label: "tool_1 evaluate + compose — scores, feedback" },
  { stage: "revising", label: "model_2 modify — revise prompts" },
];
const ORDER: Stage[] = STEPS.map((s) => s.stage);

export function PipelineStatus({ session }: { session: Session }) {
  const cur = ORDER.indexOf(session.stage);
  const done = (i: number) => (cur === -1 ? session.stage !== "idle" && session.stage !== "error" : i < cur);
  return (
    <section className="panel">
      <h2>Pipeline</h2>
      <ol className="steps">
        {STEPS.map((s, i) => (
          <li key={s.stage} className={i === cur ? "active" : done(i) ? "done" : ""}>
            <span className="dot">{i === cur ? <span className="spin" /> : done(i) ? "✓" : i + 1}</span>
            {s.label}
          </li>
        ))}
      </ol>
      <details className="log">
        <summary>Log ({session.log.length})</summary>
        {session.log.map((l, i) => (
          <div key={i}>
            <time>{new Date(l.t).toLocaleTimeString()}</time> {l.msg}
          </div>
        ))}
      </details>
    </section>
  );
}
