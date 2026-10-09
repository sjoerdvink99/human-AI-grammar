// P13: [human select] refinement_focus -> [tool extract] refinement_block -> [human specify] refinement_instruction
//      -> [tool compose] refinement_prompt -> [model modify]~ refinement_block (loop; every round is kept as a version)
// P14: [human select] accepted_refinement -> [tool modify] draft_7
import { useState } from "react";
import { draftToText, extractBlock, replaceBlock } from "../../shared/draft.ts";
import { api, useStep } from "../api.ts";
import { Focus, Status } from "../ui.tsx";
import type { PanelProps } from "./common.ts";

interface Version {
  text: string;
  instruction: string | null;
}

export function RefinePanel({ focus, actions, onDone }: PanelProps) {
  const block = extractBlock(actions.get().draft!, focus);
  const [versions, setVersions] = useState<Version[]>(block ? [{ text: block.text, instruction: null }] : []);
  const [current, setCurrent] = useState(0);
  const [instruction, setInstruction] = useState("");
  const step = useStep();

  if (!block) return <div className="status error">That paragraph no longer exists.</div>;

  const refine = () =>
    step.run(async () => {
      const base = versions[current].text;
      const r = await api.refine({ draft: draftToText(actions.get().draft!), block: base, focus: focus.text, instruction });
      setVersions((v) => [...v, { text: r.text, instruction }]);
      setCurrent(versions.length);
    });

  // P14
  const accept = (i: number) => {
    actions.commitDraft((d) => (d ? replaceBlock(d, block.id, versions[i].text) : d));
    onDone();
  };

  return (
    <div>
      <Focus text={focus.text} />
      <label className="focus-label" htmlFor="refine-instr">How should it change?</label>
      <textarea
        id="refine-instr"
        className="instruction"
        value={instruction}
        placeholder="e.g. make this more concrete; soften the claim; shorten to two sentences"
        onChange={(e) => setInstruction(e.target.value)}
      />
      <button className="primary" disabled={!instruction.trim() || step.loading} onClick={refine}>
        {versions.length > 1 ? `Refine version ${current + 1} again` : "Refine"}
      </button>
      <Status {...step} label="Refining…" onRetry={refine} />

      <div className="versions">
        {versions.map((v, i) => (
          <div key={i} className={`option ${i === current ? "current" : ""}`} onClick={() => setCurrent(i)}>
            <div className="focus-label">
              {i === 0 ? "Original paragraph" : `Version ${i + 1}`}
              {v.instruction && <span className="instr"> — “{v.instruction}”</span>}
            </div>
            <p>{v.text}</p>
            {i > 0 && (
              <button className="primary small" onClick={(e) => { e.stopPropagation(); accept(i); }}>
                Accept this version
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
