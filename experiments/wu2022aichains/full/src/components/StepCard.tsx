// A model step: its operation, inputs, and editable prompt with version history
// (Process 3 — human modify of ideation_prompt_1 → ideation_prompt_2, then re-run).
import { useEffect, useState } from "react";
import type { Chain, Step, StepStatus } from "../chain/types";

interface Props {
  chain: Chain;
  step: Step;
  status?: StepStatus;
  busy: boolean;
  onSavePrompt: (p: string) => void;
  onRun: () => void;
  onRunFrom: () => void;
}

export function StepCard({ chain, step, status, busy, onSavePrompt, onRun, onRunFrom }: Props) {
  const current = step.prompts[step.prompts.length - 1];
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(current);
  const [showVersion, setShowVersion] = useState<number | null>(null);
  useEffect(() => { if (!editing) setDraft(current); }, [current, editing]);

  const name = (id: string) => chain.layers.find((l) => l.id === id)?.name ?? id;
  const unknown = [...draft.matchAll(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g)].map((m) => m[1]).filter((id) => !step.inputs.includes(id));
  const st = status?.state ?? "idle";

  return (
    <section className={`step st-${st}`} id={`step-${step.id}`}>
      <header>
        <span className={`op op-${step.op}`}>{step.op}</span>
        <strong>{step.name}</strong>
        <span className="io">
          {step.inputs.map(name).join(" + ") || "—"} → {name(step.output)}
          {step.eachOver && <em> · for each {name(step.eachOver)}</em>}
          {step.outputKind === "subset" && <em> · selects from {name(step.subsetOf ?? "")}</em>}
        </span>
        <span className="spacer" />
        {st === "running" && <span className="spinner" aria-label="running" />}
        {st === "done" && status?.ms !== undefined && <span className="muted">{(status.ms / 1000).toFixed(1)}s</span>}
        <button onClick={onRun} disabled={busy}>Run step</button>
        <button onClick={onRunFrom} disabled={busy} title="Run this step and everything downstream">Run from here ▸</button>
      </header>

      <div className="prompt">
        <div className="prompt-head">
          <span>Prompt <code className="ident">{step.id}_prompt_{step.prompts.length}</code></span>
          {step.prompts.length > 1 && (
            <span className="versions">
              {step.prompts.map((_, i) => (
                <button key={i} className={`ver ${(showVersion ?? step.prompts.length - 1) === i ? "on" : ""}`}
                  onClick={() => setShowVersion(i === step.prompts.length - 1 ? null : i)}>v{i + 1}</button>
              ))}
            </span>
          )}
          <span className="spacer" />
          {!editing && <button onClick={() => setEditing(true)} disabled={busy}>Edit prompt</button>}
        </div>
        {editing ? (
          <>
            <textarea value={draft} rows={Math.min(14, draft.split("\n").length + 2)} onChange={(e) => setDraft(e.target.value)} />
            <div className="hint">
              Insert inputs with {step.inputs.map((id) => <code key={id}>{`{{${id}}}`}</code>)}
              {unknown.length > 0 && <span className="err"> · unknown: {unknown.join(", ")}</span>}
            </div>
            <div className="row">
              <button className="primary" disabled={draft === current}
                onClick={() => { onSavePrompt(draft); setEditing(false); setShowVersion(null); }}>
                Save as v{step.prompts.length + 1}
              </button>
              <button className="primary" disabled={draft === current || busy}
                onClick={() => { onSavePrompt(draft); setEditing(false); setShowVersion(null); setTimeout(onRunFrom, 0); }}>
                Save & run from here
              </button>
              <button onClick={() => setEditing(false)}>Cancel</button>
            </div>
          </>
        ) : (
          <pre className="prompt-text">{showVersion !== null ? step.prompts[showVersion] : current}</pre>
        )}
      </div>
      {st === "error" && <div className="error">⚠ {status?.error}</div>}
    </section>
  );
}
