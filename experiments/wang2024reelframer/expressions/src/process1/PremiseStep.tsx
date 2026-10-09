// P1.4 [human modify]      : premise_1 -> premise_2
// P1.5 [tool compose]      : premise_2 -> script_prompt_1
// P1.6 [model_1 generate]~ : script_prompt_1 -> script_1
// P1.7 [model_2 match]     : premise_2 + script_1 -> matched_spans_1   (P1.8 translate renders in ScriptStep)
import { useEffect, useState } from "react";
import { post } from "../api";
import { clearAfter, type Project } from "../state";
import { FRAMINGS, type MatchedSpan, type Premise } from "../../shared/types";
import { composeScriptPrompt } from "../../shared/tools";
import { Card, ListEditor, Status, useStep } from "../components/common";

export function PremiseStep({ p, set, onDone }: { p: Project; set: (p: Project) => void; onDone: () => void }) {
  const base = p.premise_2 ?? p.premise_1!;
  const [draft, setDraft] = useState<Premise>(base);
  useEffect(() => setDraft(p.premise_2 ?? p.premise_1!), [p.premise_1, p.premise_2]);
  const step = useStep();
  const [phase, setPhase] = useState("");

  const upd = <K extends keyof Premise>(k: K, v: Premise[K]) => setDraft({ ...draft, [k]: v });

  const commit = () =>
    step.run(async () => {
      const premise_2 = draft; // P1.4
      const script_prompt_1 = composeScriptPrompt(premise_2); // P1.5
      let next: Project = { ...clearAfter(p, "premise_1"), premise_2, script_prompt_1 };
      set(next);
      setPhase("model_1 is writing the script…");
      const script_1 = await post<string>("/api/script", { script_prompt: script_prompt_1 }); // P1.6
      next = { ...next, script_1 };
      set(next);
      setPhase("model_2 is matching the script to the premise…");
      const matched_spans_1 = await post<MatchedSpan[]>("/api/match", { premise: premise_2, script: script_1 }); // P1.7
      set({ ...next, matched_spans_1 });
      onDone();
    });

  const framing = FRAMINGS.find((f) => f.id === draft.framing);
  return (
    <Card
      step="P1 · premise"
      title="Edit the premise"
      actions={
        <button className="primary" disabled={step.busy || !draft.title.trim()} onClick={commit}>
          {p.script_1 ? "Save premise & rewrite script" : "Use premise & write script"}
        </button>
      }
    >
      <p className="muted">
        Drafted by model_1 with the <b>{framing?.label}</b> framing. Edit anything before the script is written.
      </p>
      <div className="form">
        <label>
          Title
          <input value={draft.title} onChange={(e) => upd("title", e.target.value)} />
        </label>
        <label>
          Logline
          <textarea rows={2} value={draft.logline} onChange={(e) => upd("logline", e.target.value)} />
        </label>
        <label>
          Angle
          <textarea rows={2} value={draft.angle} onChange={(e) => upd("angle", e.target.value)} />
        </label>
        <div className="cols3">
          <label>
            Target audience
            <input value={draft.target_audience} onChange={(e) => upd("target_audience", e.target.value)} />
          </label>
          <label>
            Tone
            <input value={draft.tone} onChange={(e) => upd("tone", e.target.value)} />
          </label>
          <label>
            Duration (seconds)
            <input
              type="number"
              min={15}
              max={300}
              value={draft.duration_seconds}
              onChange={(e) => upd("duration_seconds", Math.min(300, Math.max(15, Number(e.target.value) || 15)))}
            />
          </label>
        </div>
        <label>
          Setting
          <textarea rows={2} value={draft.setting} onChange={(e) => upd("setting", e.target.value)} />
        </label>
        <div className="label">Key messages</div>
        <ListEditor items={draft.key_messages} onChange={(v) => upd("key_messages", v)} placeholder="key message" />
        <div className="label">Characters</div>
        {draft.characters.map((c, i) => (
          <div className="char-row" key={i}>
            <input
              placeholder="Name"
              value={c.name}
              onChange={(e) => upd("characters", draft.characters.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
            />
            <input
              placeholder="Role"
              value={c.role}
              onChange={(e) => upd("characters", draft.characters.map((x, j) => (j === i ? { ...x, role: e.target.value } : x)))}
            />
            <textarea
              rows={2}
              placeholder="Description"
              value={c.description}
              onChange={(e) =>
                upd("characters", draft.characters.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))
              }
            />
            <button className="icon" onClick={() => upd("characters", draft.characters.filter((_, j) => j !== i))}>
              ✕
            </button>
          </div>
        ))}
        <button className="link" onClick={() => upd("characters", [...draft.characters, { name: "", role: "", description: "" }])}>
          + add character
        </button>
      </div>
      {p.script_prompt_1 && (
        <details>
          <summary>Composed script prompt (tool compose)</summary>
          <pre className="prompt">{p.script_prompt_1}</pre>
        </details>
      )}
      <Status busy={step.busy} error={step.error} label={phase} />
    </Card>
  );
}
