// P12: [human select] alternative_focus -> [tool compose] -> [model generate]~ alternative_drafts*
// -> [human select] selected_alternative -> [tool modify] draft_6
import { useEffect, useState } from "react";
import { draftToText, replaceSpan } from "../../shared/draft.ts";
import { api, useStep } from "../api.ts";
import { Focus, Status } from "../ui.tsx";
import type { PanelProps } from "./common.ts";

export function AlternativePanel({ focus, actions, onDone }: PanelProps) {
  const [alts, setAlts] = useState<string[]>([]);
  const [applyError, setApplyError] = useState<string | null>(null);
  const step = useStep();

  const generate = () =>
    step.run(async () => {
      const r = await api.alternatives(draftToText(actions.get().draft!), focus.text);
      setAlts(r.items);
    });

  useEffect(() => {
    generate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const use = (text: string) => {
    const next = replaceSpan(actions.get().draft!, focus, text);
    if (!next) return setApplyError("The selected passage has changed in the draft; select it again.");
    actions.commitDraft(next);
    onDone();
  };

  return (
    <div>
      <Focus text={focus.text} />
      <Status {...step} label="Writing alternatives…" onRetry={generate} />
      {alts.map((a, i) => (
        <div key={i} className="option">
          <p>{a}</p>
          <button className="primary small" onClick={() => use(a)}>Use this</button>
        </div>
      ))}
      {alts.length > 0 && (
        <button disabled={step.loading} onClick={generate}>Regenerate</button>
      )}
      {applyError && <div className="status error">{applyError}</div>}
    </div>
  );
}
