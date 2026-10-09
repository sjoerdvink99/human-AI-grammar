import { CONTEXT_QUESTIONS, type ProjectContext } from "../../../shared/schemas";

/** Read-only view of project_context_1 so the user can see what the AI assistance is grounded in. */
export function ContextView({ ctx }: { ctx: ProjectContext }) {
  return (
    <div className="context-view">
      <p className="muted small">The project context every AI suggestion is grounded in.</p>
      <dl>
        <dt>Type</dt>
        <dd>{ctx.guideType}</dd>
        {CONTEXT_QUESTIONS.map((q) => (
          <div key={q.key}>
            <dt>{q.label}</dt>
            <dd className="prewrap">{String(ctx[q.key])}</dd>
          </div>
        ))}
        <dt>Mode / target length</dt>
        <dd>
          {ctx.mode} · {ctx.targetMinutes} minutes
        </dd>
      </dl>
    </div>
  );
}
