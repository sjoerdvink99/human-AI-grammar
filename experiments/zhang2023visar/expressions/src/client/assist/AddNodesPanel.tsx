// P7 (counterarguments) and P9 (evidence) share one shape:
// [human select] focus -> [tool compose] prompt -> [model generate]~ suggestions* -> [human select] selected*
// -> [tool compose] outline (new child nodes) -> [tool compose] draft prompts* -> [model generate]~ drafts* -> [tool compose] draft
import { useEffect, useState } from "react";
import { composeDraft, draftToText, matchSpanToNode } from "../../shared/draft.ts";
import { addChildren, type NodeKind } from "../../shared/outline.ts";
import { api, useStep } from "../api.ts";
import { CheckList, Focus, Status, toggle } from "../ui.tsx";
import type { PanelProps } from "./common.ts";

interface Config {
  kind: NodeKind;
  generate: (draft: string, focus: string) => Promise<{ items: string[] }>;
  noun: string;
}

export const COUNTER: Config = { kind: "counterargument", generate: api.counterarguments, noun: "counterargument" };
export const EVIDENCE: Config = { kind: "evidence", generate: api.evidence, noun: "evidence" };

export function AddNodesPanel({ focus, actions, config, onDone }: PanelProps & { config: Config }) {
  const [items, setItems] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [progress, setProgress] = useState("");
  const gen = useStep();
  const add = useStep();

  const generate = () =>
    gen.run(async () => {
      const d = actions.get().draft!;
      const r = await config.generate(draftToText(d), focus.text);
      setItems(r.items);
      setSelected([]);
    });

  useEffect(() => {
    generate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const addToOutlineAndDraft = () =>
    add.run(async () => {
      const { outline, draft } = actions.get();
      if (!outline || !draft) return;
      const parentId = matchSpanToNode(draft, focus) ?? outline.id;
      // [tool compose] outline_6 / outline_7
      const { outline: next, ids } = addChildren(outline, parentId, config.kind, selected);
      actions.commitOutline(next);
      // [tool compose] draft prompts* + [model generate]~ drafts*
      const blocks = await api.draftBlocks(next, ids, draftToText(draft), (d, t) => setProgress(`Writing ${d}/${t}…`));
      // [tool compose] draft_2 / draft_4
      actions.commitDraft((d) => composeDraft(actions.get().outline ?? next, d, blocks));
      onDone();
    });

  return (
    <div>
      <Focus text={focus.text} />
      <Status {...gen} label={`Generating ${config.noun} suggestions…`} onRetry={generate} />
      {items.length > 0 && (
        <>
          <CheckList items={items} selected={selected} onToggle={(i) => setSelected((s) => toggle(s, i))} />
          <div className="row">
            <button className="primary" disabled={!selected.length || add.loading} onClick={addToOutlineAndDraft}>
              Add {selected.length || ""} to outline and draft
            </button>
            <button disabled={gen.loading} onClick={generate}>Regenerate</button>
          </div>
        </>
      )}
      <Status loading={add.loading} error={add.error} label={progress || "Adding…"} />
    </div>
  );
}
