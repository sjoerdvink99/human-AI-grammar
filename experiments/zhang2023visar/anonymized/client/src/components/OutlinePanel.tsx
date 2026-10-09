import { useEffect, useRef, useState } from "react";
import { useStore } from "../store";
import { addChildren, findNode, matchNodeToSpan, sectionIdOf, updateNode } from "../../../shared/outline";
import type { OutlineNode } from "../../../shared/types";
import { changedSections, draftSections } from "../drafting";
import { Status } from "./Candidates";

/** r9 outline view. P3 direct editing; P16 node → draft match; launch point for P4/P5/P6/P7/P9/P10/P12. */
export function OutlinePanel({ onNewOutline }: { onNewOutline: () => void }) {
  const store = useStore();
  const { ws, ui, commitOutline, undoOutline, commitDraft, openFlow } = store;
  const outline = ws.outline!;
  const [drafting, setDrafting] = useState<{ loading: boolean; error: string | null; label?: string }>({ loading: false, error: null });

  const changed = changedSections(outline, ws.draft, ws.drafted);
  const hasDraft = ws.draft.length > 0;
  const sel = ui.selectedNodeId ? findNode(outline, ui.selectedNodeId) : undefined;
  const isRoot = sel?.id === outline.id;

  // P16: [human select] r62 → [tool match] r63
  const selectNode = (id: string) => {
    const n = findNode(outline, id);
    const span = n ? matchNodeToSpan(outline, ws.draft, { nodeId: id, text: n.text }) : undefined;
    store.setUi({ selectedNodeId: id, matchedSpan: span ?? null, matchedNode: null });
  };

  // P4 (all sections) and P5 (changed sections only)
  const runDraft = async (ids: string[], reason: string, label: string) => {
    setDrafting({ loading: true, error: null, label });
    try {
      const d = await draftSections(outline, ws.draft, ids, reason);
      commitDraft(d, { outline, ids });
      setDrafting({ loading: false, error: null });
    } catch (e) {
      setDrafting({ loading: false, error: (e as Error).message });
    }
  };
  const draftAll = () =>
    runDraft(outline.children.map((c) => c.id), "Write a first draft of this section.", `Drafting ${outline.children.length} sections…`);
  const updateChanged = () =>
    runDraft(changed, "The outline of this section was edited; write the section anew so it reflects the current outline.", `Updating ${changed.length} section(s)…`);

  return (
    <section className="panel outline">
      <header>
        <h2>Outline</h2>
        <div className="tools">
          <button className="ghost" onClick={undoOutline} disabled={!ws.outlineHistory.length} title="Revert to the previous outline version">
            ↶ Undo
          </button>
          <button className="ghost" onClick={onNewOutline} title="Start a new outline from the notes">
            New…
          </button>
        </div>
      </header>

      <div className="draft-actions">
        {!hasDraft ? (
          <button className="primary" onClick={draftAll} disabled={drafting.loading || !outline.children.length}>
            Write draft from outline →
          </button>
        ) : changed.length ? (
          <button className="primary" onClick={updateChanged} disabled={drafting.loading}>
            Update draft for {changed.length} changed section{changed.length > 1 ? "s" : ""} →
          </button>
        ) : (
          <span className="hint ok">✓ Draft matches outline</span>
        )}
        <Status loading={drafting.loading} error={drafting.error} label={drafting.label} />
      </div>

      <div className="tree" onClick={(e) => e.target === e.currentTarget && store.setUi({ selectedNodeId: null, matchedSpan: null })}>
        <TreeNode n={outline} depth={0} changed={hasDraft ? new Set(changed) : new Set()} onSelect={selectNode} />
        <button
          className="ghost add"
          onClick={() => commitOutline(addChildren(outline, outline.id, ["New section"], "human"))}
          title="Add a section"
        >
          + section
        </button>
      </div>

      {sel && (
        <div className="node-actions">
          <div className="eyebrow">Selected: {sel.text.slice(0, 60)}</div>
          <div className="row wrap">
            <button onClick={() => openFlow({ kind: "expand", nodeId: sel.id })} title="P7">
              Expand with sub-points
            </button>
            {!isRoot && (
              <button onClick={() => openFlow({ kind: "siblings", nodeId: sel.id })} title="P9">
                Suggest items next to this
              </button>
            )}
            {!isRoot && hasDraft && sectionIdOf(outline, sel.id) && (
              <button onClick={() => openFlow({ kind: "alternatives", nodeId: sel.id })} title="P12">
                Alternative section texts
              </button>
            )}
            {!isRoot && (
              <button onClick={() => openFlow({ kind: "consistency", nodeId: sel.id })} title="P10">
                Edit & fix related items
              </button>
            )}
            <button onClick={() => openFlow({ kind: "brainstorm", nodeId: sel.id, focus: sel.text })} title="P6">
              Brainstorm
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

function TreeNode({ n, depth, changed, onSelect }: { n: OutlineNode; depth: number; changed: Set<string>; onSelect: (id: string) => void }) {
  const { ws, ui, commitOutline } = useStore();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(n.text);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => setText(n.text), [n.text]);
  useEffect(() => {
    if (editing) ref.current?.focus();
  }, [editing]);
  const outline = ws.outline!;
  const selected = ui.selectedNodeId === n.id;
  const matched = ui.matchedNode?.nodeId === n.id;

  // P3 / P2(last step) [human modify] r9
  const save = () => {
    setEditing(false);
    if (text.trim() && text !== n.text) commitOutline(updateNode(outline, n.id, (x) => ({ ...x, text: text.trim() })));
    else setText(n.text);
  };
  const remove = () => commitOutline(updateNode(outline, n.id, () => null));
  const addChild = () => commitOutline(addChildren(outline, n.id, ["New point"], "human"));
  const move = (dir: -1 | 1) => {
    const parentOf = (root: OutlineNode): OutlineNode | undefined =>
      root.children.some((c) => c.id === n.id) ? root : root.children.map(parentOf).find(Boolean);
    const p = parentOf(outline);
    if (!p) return;
    commitOutline(
      updateNode(outline, p.id, (pp) => {
        const i = pp.children.findIndex((c) => c.id === n.id);
        const j = i + dir;
        if (j < 0 || j >= pp.children.length) return pp;
        const ch = [...pp.children];
        [ch[i], ch[j]] = [ch[j], ch[i]];
        return { ...pp, children: ch };
      }),
    );
  };

  return (
    <div className={`tnode d${Math.min(depth, 3)}`}>
      <div
        className={`trow ${selected ? "sel" : ""} ${matched ? "matched" : ""}`}
        onClick={() => onSelect(n.id)}
        onDoubleClick={() => setEditing(true)}
      >
        <span className="bullet">{depth === 0 ? "◆" : depth === 1 ? "●" : "○"}</span>
        {editing ? (
          <input
            ref={ref}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onBlur={save}
            onKeyDown={(e) => {
              if (e.key === "Enter") save();
              if (e.key === "Escape") {
                setText(n.text);
                setEditing(false);
              }
            }}
          />
        ) : (
          <span className="ttext">{n.text}</span>
        )}
        {n.source === "notes" && <span className="tag">from notes</span>}
        {changed.has(n.id) && <span className="tag warn" title="Outline changed since this section was drafted">changed</span>}
        {selected && !editing && (
          <span className="row-tools" onClick={(e) => e.stopPropagation()}>
            <button className="mini" onClick={() => setEditing(true)} title="Edit">
              ✎
            </button>
            <button className="mini" onClick={addChild} title="Add child">
              +
            </button>
            {depth > 0 && (
              <>
                <button className="mini" onClick={() => move(-1)} title="Move up">
                  ↑
                </button>
                <button className="mini" onClick={() => move(1)} title="Move down">
                  ↓
                </button>
                <button className="mini" onClick={remove} title="Delete">
                  ✕
                </button>
              </>
            )}
          </span>
        )}
      </div>
      {n.note && <div className="tnote">↳ {n.note}</div>}
      {n.children.map((c) => (
        <TreeNode key={c.id} n={c} depth={depth + 1} changed={changed} onSelect={onSelect} />
      ))}
    </div>
  );
}
