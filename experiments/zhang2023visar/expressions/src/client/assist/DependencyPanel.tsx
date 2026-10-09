// P10: [human select] parent_focus -> [human modify] outline_8 -> [tool extract] dependent_nodes*
// -> [human select] dependent_node -> [tool compose] dependency_prompt -> [model generate]~ replacement_topics*
// -> [human select] replacement_topic -> [tool modify] outline_9 -> [tool compose] dependency_draft_prompt
// -> [model generate]~ dependent_draft -> [tool modify] draft; then back to the dependents list (loop)
import { useState } from "react";
import { composeDraft, draftToText, replaceBlockForNode } from "../../shared/draft.ts";
import { descendants, findNode, updateNodeText, type OutlineNode } from "../../shared/outline.ts";
import { api, useStep } from "../api.ts";
import type { Actions } from "../store.ts";
import { Focus, Status } from "../ui.tsx";

type DepStatus = "pending" | "updated" | "kept";

export function DependencyPanel({ nodeId, actions, onDone }: { nodeId: string; actions: Actions; onDone: () => void }) {
  const initial = findNode(actions.get().outline!, nodeId);
  const [previousText] = useState(initial?.text ?? "");
  const [text, setText] = useState(initial?.text ?? "");
  const [dependents, setDependents] = useState<OutlineNode[] | null>(null); // dependent_nodes_1*
  const [status, setStatus] = useState<Record<string, DepStatus>>({});
  const [current, setCurrent] = useState<OutlineNode | null>(null); // dependent_node_1
  const [topics, setTopics] = useState<string[]>([]); // replacement_topics_1*
  const topicStep = useStep();
  const applyStep = useStep();

  if (!initial) return <div className="status error">That outline item no longer exists.</div>;

  // [human modify] outline_8, then [tool extract] dependent_nodes_1*
  const saveParent = () => {
    const t = text.trim();
    if (!t) return;
    const next = updateNodeText(actions.get().outline!, nodeId, t);
    actions.commitOutline(next);
    setDependents(descendants(next, nodeId));
  };

  const pick = (n: OutlineNode) => {
    setCurrent(n);
    setTopics([]);
    topicStep.run(async () => {
      const r = await api.replacementTopics({ outline: actions.get().outline!, parentId: nodeId, previousParentText: previousText, nodeId: n.id });
      setTopics(r.items);
    });
  };

  const choose = (topic: string) =>
    applyStep.run(async () => {
      if (!current) return;
      // [tool modify] outline_9
      const outline = updateNodeText(actions.get().outline!, current.id, topic);
      actions.commitOutline(outline);
      const draft = actions.get().draft;
      if (current.kind !== "aspect") {
        // [model generate]~ dependent_draft_1, then [tool modify] draft
        const [block] = await api.draftBlocks(outline, [current.id], draft ? draftToText(draft) : undefined);
        if (block) {
          actions.commitDraft((d) =>
            d && d.blocks.some((b) => b.nodeId === current.id) ? replaceBlockForNode(d, current.id, block.text, topic) : composeDraft(actions.get().outline!, d, [block]),
          );
        }
      } else {
        actions.commitDraft((d) => (d ? composeDraft(actions.get().outline!, d, []) : d));
      }
      setStatus((s) => ({ ...s, [current.id]: "updated" }));
      setCurrent(null);
      setTopics([]);
    });

  const keep = () => {
    if (!current) return;
    setStatus((s) => ({ ...s, [current.id]: "kept" }));
    setCurrent(null);
  };

  if (!dependents)
    return (
      <div>
        <p className="hint">Change this outline item; afterwards you can update the items that depend on it, one by one.</p>
        <textarea className="instruction" value={text} onChange={(e) => setText(e.target.value)} />
        <button className="primary" disabled={!text.trim() || text.trim() === previousText} onClick={saveParent}>
          Save change and show dependents
        </button>
      </div>
    );

  if (current)
    return (
      <div>
        <Focus label="Changed item" text={findNode(actions.get().outline!, nodeId)?.text ?? ""} />
        <Focus label={`Dependent ${current.kind}`} text={current.text} />
        <Status {...topicStep} label="Suggesting replacements…" onRetry={() => pick(current)} />
        {topics.map((t, i) => (
          <div key={i} className="option">
            <p>{t}</p>
            <button className="primary small" disabled={applyStep.loading} onClick={() => choose(t)}>
              Use this and rewrite its paragraph
            </button>
          </div>
        ))}
        <Status {...applyStep} label="Rewriting the paragraph…" />
        <div className="row">
          <button onClick={keep}>Keep original</button>
          <button className="link" onClick={() => setCurrent(null)}>Back to list</button>
        </div>
      </div>
    );

  return (
    <div>
      <Focus label="Changed item" text={findNode(actions.get().outline!, nodeId)?.text ?? ""} />
      <p className="hint">Its own paragraph is marked ● in the outline; use “Update draft” to rewrite it.</p>
      <div className="focus-label">Dependent items — pick one to update</div>
      <ul className="deps">
        {dependents.map((d) => {
          const live = findNode(actions.get().outline!, d.id);
          return (
            <li key={d.id} className={status[d.id] ?? "pending"}>
              <button className="dep" disabled={!live} onClick={() => live && pick(live)}>
                <span className={`badge kind-${d.kind}`}>{d.kind}</span> {live?.text ?? d.text}
              </button>
              <span className="dep-status">{status[d.id] ?? ""}</span>
            </li>
          );
        })}
      </ul>
      <button onClick={onDone}>Done</button>
    </div>
  );
}
