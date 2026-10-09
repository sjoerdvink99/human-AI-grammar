// P1.8  [tool translate] : script_1 + matched_spans_1 -> highlighted_script_1
// P1.9  [human modify]   : script_1 -> script_2
// P1.10 [model_2 match]  : premise_2 + script_2 -> matched_spans_2
// P1.11 [tool translate] : script_2 + matched_spans_2 -> highlighted_script_2
import { useState } from "react";
import { post } from "../api";
import { clearAfter, type Project } from "../state";
import type { MatchedSpan } from "../../shared/types";
import { Card, Status, useStep } from "../components/common";
import { HighlightedScript } from "../components/HighlightedScript";

export function ScriptStep({ p, set, onNext }: { p: Project; set: (p: Project) => void; onNext: () => void }) {
  const premise = p.premise_2!;
  const current = p.script_2 ?? p.script_1 ?? "";
  const spans = p.script_2 ? p.matched_spans_2 : p.matched_spans_1;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(current);
  const [compare, setCompare] = useState(false);
  const step = useStep();
  const regen = useStep();

  const saveAndRecheck = () =>
    step.run(async () => {
      const script_2 = draft; // P1.9
      let next: Project = { ...clearAfter(p, "matched_spans_1"), script_2 };
      set(next);
      setEditing(false);
      const matched_spans_2 = await post<MatchedSpan[]>("/api/match", { premise, script: script_2 }); // P1.10
      next = { ...next, matched_spans_2 };
      set(next);
    });

  const acceptUnchanged = () => {
    // human modify with no change: script_2 carries script_1 forward, so its spans are the same.
    set({ ...clearAfter(p, "matched_spans_1"), script_2: p.script_1, matched_spans_2: p.matched_spans_1 });
  };

  // retry of [model_2 match] when an earlier attempt failed
  const rematch = () =>
    step.run(async () => {
      const script = p.script_2 ?? p.script_1!;
      const spans = await post<MatchedSpan[]>("/api/match", { premise, script });
      set(p.script_2 ? { ...p, matched_spans_2: spans } : { ...p, matched_spans_1: spans });
    });

  const regenerate = () =>
    regen.run(async () => {
      const script_1 = await post<string>("/api/script", { script_prompt: p.script_prompt_1 });
      let next: Project = { ...clearAfter(p, "script_prompt_1"), script_1 };
      set(next);
      const matched_spans_1 = await post<MatchedSpan[]>("/api/match", { premise, script: script_1 });
      set({ ...next, matched_spans_1 });
    });

  if (!p.script_1)
    return (
      <Card step="P1 · script" title="Script">
        <p className="muted">Commit a premise in tab 1 to write the script.</p>
      </Card>
    );

  return (
    <Card
      step={`P1 · script v${p.script_2 ? 2 : 1}`}
      title={premise.title}
      actions={
        <>
          {!editing && !p.script_2 && (
            <button disabled={regen.busy || step.busy} onClick={regenerate} title="Generate a new script from the same prompt">
              ↻ Regenerate
            </button>
          )}
          {!editing && p.script_2 && p.script_1 !== p.script_2 && (
            <button className={compare ? "on" : ""} onClick={() => setCompare(!compare)}>
              Compare with v1
            </button>
          )}
          {!editing && (
            <button
              disabled={step.busy}
              onClick={() => {
                setDraft(current);
                setEditing(true);
              }}
            >
              ✎ Edit script
            </button>
          )}
          {!editing && !p.script_2 && (
            <button className="primary" onClick={acceptUnchanged}>
              Accept script as is
            </button>
          )}
          {!editing && p.script_2 && p.matched_spans_2 && (
            <button className="primary" onClick={onNext}>
              Continue to visuals →
            </button>
          )}
        </>
      }
    >
      {editing ? (
        <>
          <textarea className="script-edit" rows={24} value={draft} onChange={(e) => setDraft(e.target.value)} />
          <div className="row-actions">
            <button onClick={() => setEditing(false)}>Cancel</button>
            <button className="primary" disabled={!draft.trim()} onClick={saveAndRecheck}>
              Save & re-check against premise
            </button>
          </div>
        </>
      ) : compare && p.script_2 ? (
        <div className="compare">
          <div>
            <h3>v1 (generated)</h3>
            <HighlightedScript script={p.script_1} spans={p.matched_spans_1 ?? []} premise={premise} />
          </div>
          <div>
            <h3>v2 (edited)</h3>
            <HighlightedScript script={p.script_2} spans={p.matched_spans_2 ?? []} premise={premise} />
          </div>
        </div>
      ) : spans ? (
        <HighlightedScript script={current} spans={spans} premise={premise} />
      ) : (
        <>
          <pre className="script-view">{current}</pre>
          {!step.busy && !regen.busy && (
            <button onClick={rematch}>Match script against premise</button>
          )}
        </>
      )}
      <Status busy={step.busy} error={step.error} label="model_2 is re-checking the script against the premise…" />
      <Status busy={regen.busy} error={regen.error} label="model_1 is rewriting the script…" />
    </Card>
  );
}
