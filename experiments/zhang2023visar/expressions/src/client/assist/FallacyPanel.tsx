// P8: [human select] fallacy_focus -> [model evaluate]~ logical_fallacies* -> [human select] selected_fallacies*
// -> [tool compose] fallacy_revision_prompt -> [model modify]~ fallacy_revisions* -> [human select] -> [tool modify] draft_3
import { useEffect, useState } from "react";
import type { Fallacy } from "../../shared/api.ts";
import { draftToText, replaceSpan } from "../../shared/draft.ts";
import { api, useStep } from "../api.ts";
import { CheckList, Focus, Status, toggle } from "../ui.tsx";
import type { PanelProps } from "./common.ts";

export function FallacyPanel({ focus, actions, onDone }: PanelProps) {
  const [fallacies, setFallacies] = useState<Fallacy[] | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [revisions, setRevisions] = useState<string[]>([]);
  const [applyError, setApplyError] = useState<string | null>(null);
  const evalStep = useStep();
  const revStep = useStep();
  const draftText = () => draftToText(actions.get().draft!);
  const key = (f: Fallacy) => `${f.name}: ${f.quote}`;

  const evaluate = () =>
    evalStep.run(async () => {
      const r = await api.fallacies(draftText(), focus.text);
      setFallacies(r.fallacies);
      setSelected(r.fallacies.map(key));
      setRevisions([]);
    });

  useEffect(() => {
    evaluate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const revise = () =>
    revStep.run(async () => {
      const chosen = (fallacies ?? []).filter((f) => selected.includes(key(f)));
      const r = await api.fallacyRevisions(draftText(), focus.text, chosen);
      setRevisions(r.items);
    });

  const use = (text: string) => {
    const d = actions.get().draft!;
    const next = replaceSpan(d, focus, text);
    if (!next) return setApplyError("The selected passage has changed in the draft; select it again.");
    actions.commitDraft(next);
    onDone();
  };

  return (
    <div>
      <Focus text={focus.text} />
      <Status {...evalStep} label="Checking for logical fallacies…" onRetry={evaluate} />
      {fallacies && fallacies.length === 0 && (
        <div className="verdict ok">
          No logical fallacies found in this passage. <button className="link" onClick={evaluate}>Check again</button>
        </div>
      )}
      {fallacies && fallacies.length > 0 && (
        <>
          <div className="focus-label">Fallacies found — choose which to fix</div>
          <CheckList
            items={fallacies.map(key)}
            selected={selected}
            onToggle={(k) => setSelected((s) => toggle(s, k))}
            render={(k) => {
              const f = fallacies.find((x) => key(x) === k)!;
              return (
                <span className="fallacy">
                  <strong>{f.name}</strong>
                  {f.quote && <q>{f.quote}</q>}
                  <span className="explain">{f.explanation}</span>
                </span>
              );
            }}
          />
          <div className="row">
            <button className="primary" disabled={!selected.length || revStep.loading} onClick={revise}>
              Suggest revisions
            </button>
            <button disabled={evalStep.loading} onClick={evaluate}>Check again</button>
          </div>
        </>
      )}
      <Status {...revStep} label="Writing revisions…" onRetry={revise} />
      {revisions.map((r, i) => (
        <div key={i} className="option">
          <p>{r}</p>
          <button className="primary small" onClick={() => use(r)}>Use this revision</button>
        </div>
      ))}
      {applyError && <div className="status error">{applyError}</div>}
    </div>
  );
}
