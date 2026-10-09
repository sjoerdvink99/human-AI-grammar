// P4 (alternatives for a selection) and P5 (alternatives following a custom instruction).
import { useEffect, useState } from "react";
import { post } from "./api.ts";
import { CandidatePicker, Status, useAsync } from "./common.tsx";
import type { Brief, Doc, Selection } from "../../shared/types.ts";

export function RewritePanel({
  doc,
  brief,
  selection,
  onApply,
}: {
  doc: Doc;
  brief: Brief;
  selection: Selection | null; // r6 / r9
  onApply: (sel: Selection, replacement: string) => void;
}) {
  const [instruction, setInstruction] = useState(""); // r10
  const [result, setResult] = useState<{ sel: Selection; items: string[]; instruction?: string } | null>(null); // r7 / r11
  const job = useAsync<string[]>();

  useEffect(() => setResult(null), [selection?.paragraphId, selection?.start, selection?.end]);

  async function run(custom: boolean) {
    if (!selection) return;
    const sel = selection;
    const ins = custom ? instruction : undefined;
    const items = await job.run(() => post<string[]>("/api/rewrite", { doc, brief, selection: sel, instruction: ins }));
    if (items) setResult({ sel, items, instruction: ins });
  }

  if (!selection) return <p className="muted">Select text in the document (or click ¶ on a paragraph) to get rewrites.</p>;
  return (
    <div>
      <div className="quote">“{selection.text}”</div>
      <div className="row">
        <button onClick={() => run(false)} disabled={job.loading}>✨ Suggest alternatives</button>
      </div>
      <div className="or">or tell the editor what to do</div>
      <textarea rows={2} placeholder="e.g. make it more vivid, shorten to one sentence…" value={instruction} onChange={(e) => setInstruction(e.target.value)} />
      <button onClick={() => run(true)} disabled={job.loading || !instruction.trim()}>Rewrite with instruction</button>
      <Status loading={job.loading} error={job.error} label="Editor model is rewriting…" />
      {result && (
        <>
          <div className="small muted section-head">
            {result.instruction ? <>Rewrites for “{result.instruction}” <span className="rep">r11*</span></> : <>Alternatives <span className="rep">r7*</span></>}
            <button className="small-btn" onClick={() => run(!!result.instruction)} disabled={job.loading}>↻ Regenerate</button>
          </div>
          <CandidatePicker
            selectionId={result.instruction ? "r12" : "r8"}
            items={result.items}
            render={(t) => t}
            toText={(t) => t}
            onApply={(_t, edited) => {
              onApply(result.sel, edited);
              setResult(null);
            }}
            applyLabel="Replace selection"
          />
        </>
      )}
    </div>
  );
}
