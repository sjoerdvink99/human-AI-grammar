// Progress of process 2 and the intermediate representations it produced.
import type { Process2Trace, NarrativeNode } from "../types";
import type { StepName } from "../pipeline/process2";

export const STEPS: { name: StepName; label: string; actor: string; generative?: boolean }[] = [
  { name: "extract", label: "Extract selected code, markdown, outputs", actor: "tool extract" },
  { name: "matchTemplates", label: "Match template titles", actor: "tool match" },
  { name: "markdownTitle", label: "Extract markdown title", actor: "tool extract" },
  { name: "gnnTitle", label: "Structure-aware title (model 1)", actor: "model_1 generate", generative: true },
  { name: "t5Title", label: "Code-summary title (model 2)", actor: "model_2 generate", generative: true },
  { name: "composeTitles", label: "Compose title candidates", actor: "tool compose" },
  { name: "codeGroups", label: "Group related code", actor: "tool compose" },
  { name: "bullets", label: "Write bullet points (model 3)", actor: "model_3 generate", generative: true },
  { name: "assign", label: "Assign narrative roles", actor: "tool assign" },
  { name: "backbone", label: "Compose narrative backbone", actor: "tool compose" },
  { name: "translate", label: "Lay out the slide", actor: "tool translate" },
];

export type StepStatus = Partial<Record<StepName, "start" | "done">>;

export function PipelineProgress({ status }: { status: StepStatus }) {
  return (
    <ol className="pipeline">
      {STEPS.map((s) => (
        <li key={s.name} className={status[s.name] ?? "todo"}>
          <span className="dot">{status[s.name] === "done" ? "✓" : status[s.name] === "start" ? <span className="spin" /> : "·"}</span>
          {s.label} <code>[{s.actor}]{s.generative ? "~" : ""}</code>
        </li>
      ))}
    </ol>
  );
}

function Backbone({ node }: { node: NarrativeNode }) {
  return (
    <ul className="backbone">
      {node.children.map((c, i) => (
        <li key={i}>
          {c.kind === "section" && <b>{c.label}</b>}
          {c.kind === "bullet" && <span>• {c.text}</span>}
          {c.kind === "output" && <span className="muted">[{c.output?.output.kind} output]</span>}
          {c.children.length > 0 && <Backbone node={c} />}
        </li>
      ))}
    </ul>
  );
}

export function TraceView({ trace }: { trace: Process2Trace }) {
  return (
    <details className="trace">
      <summary>How this slide was generated</summary>
      <dl>
        <dt>Template titles</dt><dd>{trace.templateTitles.join(" · ") || "—"}</dd>
        <dt>Markdown title</dt><dd>{trace.markdownTitle || "—"}</dd>
        <dt>Model 1 (structure-aware) title</dt><dd>{trace.gnnTitle || "—"}</dd>
        <dt>Model 2 (code-summary) title</dt><dd>{trace.t5Title || "—"}</dd>
        <dt>Code groups → narrative role</dt>
        <dd>{trace.codeGroups.map((g) => `${g.id} (${g.cellIds.length} cells): ${trace.cellGroups.find((c) => c.groupId === g.id)?.label}`).join(" · ") || "—"}</dd>
        <dt>Narrative backbone</dt><dd><Backbone node={trace.narrativeBackbone} /></dd>
      </dl>
    </details>
  );
}
