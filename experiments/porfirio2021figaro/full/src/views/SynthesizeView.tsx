// Process 4 — Synthesize Interaction Program.
// scene_recordings_2 → [tool_4 translate] execution_traces → [tool_4 compose] interaction_program.
import { useMemo } from "react";
import type { ExecutionTrace, InteractionProgram, Project } from "../../shared/types.ts";
import { abstractTrace, formatTrace, synthesizeProgram } from "../tools/synthesis.ts";
import { selectUndefinedUtterances } from "../tools/recording.ts";
import { Code } from "../components/Code.tsx";
import { ProgramGraph } from "../components/ProgramGraph.tsx";

interface Props {
  project: Project;
  onSynthesized: (traces: ExecutionTrace[], program: InteractionProgram) => void;
  goResolve: () => void;
  goDeploy: () => void;
}

export function SynthesizeView({ project, onSynthesized, goResolve, goDeploy }: Props) {
  const unresolved = project.scenes.reduce((n, s) => n + (project.captures[s.id] ? selectUndefinedUtterances(project.captures[s.id].speechLabels).length : 0), 0);
  const fresh = useMemo(() => project.scenes.map(abstractTrace), [project.scenes]);
  const stale = !!project.program && JSON.stringify(fresh) !== JSON.stringify(project.traces);
  const warnings = useMemo(() => (project.traces.length ? synthesizeProgram(project.traces).warnings : []), [project.traces]);

  if (project.scenes.length === 0) return <div className="view"><p className="empty">Record scenes first (step 2).</p></div>;

  const run = () => {
    const traces = project.scenes.map(abstractTrace); // [tool_4 translate]
    const { program } = synthesizeProgram(traces); // [tool_4 compose]
    onSynthesized(traces, program);
  };

  return (
    <div className="view">
      <h2>4 · Synthesize the interaction program</h2>
      <div className="toolbar">
        <button className="primary" disabled={unresolved > 0} onClick={run}>
          {project.program ? "Re-synthesize from scenes" : "Synthesize program"}
        </button>
        {unresolved > 0 && (
          <span className="hint warn">
            {unresolved} utterance(s) still need review. <button className="link" onClick={goResolve}>Resolve them first</button>
          </span>
        )}
        {stale && <span className="hint warn">Scenes changed since the last synthesis.</span>}
        <span className="hint">{project.scenes.length} scene(s)</span>
      </div>
      {project.program && (
        <div className="two-col">
          <section>
            <h3>Execution traces</h3>
            {project.traces.map((t) => <Code key={t.sceneId} text={formatTrace(t)} />)}
          </section>
          <section>
            <h3>Interaction program</h3>
            {warnings.map((w, i) => <p key={i} className="hint warn">{w}</p>)}
            <ProgramGraph program={project.program} />
            <button className="primary" onClick={goDeploy}>Test / deploy on robot →</button>
          </section>
        </div>
      )}
    </div>
  );
}
