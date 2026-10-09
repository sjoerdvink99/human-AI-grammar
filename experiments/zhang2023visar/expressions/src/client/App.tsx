import { useState } from "react";
import {
  composeDraft,
  draftToText,
  matchNodeToBlock,
  matchSpanToNode,
  needsModel,
  orphanBlocks,
  replaceBlock,
  staleNodes,
  type SpanSelection,
} from "../shared/draft.ts";
import { flatten } from "../shared/outline.ts";
import { api, useStep } from "./api.ts";
import { AddNodesPanel, COUNTER, EVIDENCE } from "./assist/AddNodesPanel.tsx";
import { AlternativePanel } from "./assist/AlternativePanel.tsx";
import { DependencyPanel } from "./assist/DependencyPanel.tsx";
import { ElaboratePanel } from "./assist/ElaboratePanel.tsx";
import { FallacyPanel } from "./assist/FallacyPanel.tsx";
import { RefinePanel } from "./assist/RefinePanel.tsx";
import { DraftView, TOOL_LABEL, type Tool } from "./DraftView.tsx";
import { OutlineView } from "./OutlineView.tsx";
import { PlanView } from "./PlanView.tsx";
import { useDoc } from "./store.ts";
import { Status } from "./ui.tsx";

type Panel = { key: number; tool: Tool; focus: SpanSelection } | { key: number; tool: "dependents"; nodeId: string };

export function App() {
  const [doc, actions] = useDoc();
  const [mode, setMode] = useState<"plan" | "write">(doc.draft ? "write" : "plan");
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [highlightedBlockId, setHighlightedBlockId] = useState<string | null>(null);
  const [selection, setSelection] = useState<SpanSelection | null>(null);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [progress, setProgress] = useState("");
  const draftStep = useStep();

  // P4: outline_1 -> [tool compose] draft_prompts_1* -> [model generate]~ draft_blocks_1* -> [tool compose] draft_1
  const writeDraft = async () => {
    const outline = actions.get().outline;
    if (!outline) return;
    if (actions.get().draft && !confirm("Rewrite the whole draft from the outline? Your current draft is kept as an earlier version (Undo).")) return;
    await draftStep.run(async () => {
      const ids = flatten(outline).map((f) => f.node).filter(needsModel).map((n) => n.id);
      const blocks = await api.draftBlocks(outline, ids, undefined, (d, t) => setProgress(`Writing block ${d} of ${t}…`));
      actions.commitDraft(composeDraft(outline, null, blocks));
      setMode("write");
    });
  };

  // P5: outline_5 -> [tool compose] revised_draft_prompts_1* -> [model generate]~ revised_draft_blocks_1* -> [tool compose] draft
  const updateDraft = async () => {
    const { outline, draft } = actions.get();
    if (!outline || !draft) return;
    const ids = staleNodes(outline, draft).filter(needsModel).map((n) => n.id);
    const blocks = ids.length
      ? await api.draftBlocks(outline, ids, draftToText(draft), (d, t) => setProgress(`Rewriting block ${d} of ${t}…`))
      : [];
    actions.commitDraft((d) => composeDraft(actions.get().outline ?? outline, d, blocks));
  };

  // P15: text_focus_1 -> [tool match] corresponding_node_1
  const onSelectSpan = (span: SpanSelection | null) => {
    setSelection(span);
    if (span && doc.draft) {
      setSelectedNodeId(matchSpanToNode(doc.draft, span));
      setHighlightedBlockId(null);
    }
  };
  const onClickBlock = (blockId: string) => {
    const b = doc.draft?.blocks.find((x) => x.id === blockId);
    if (b) {
      setSelectedNodeId(b.nodeId);
      setHighlightedBlockId(blockId);
    }
  };
  // P16: outline_focus_1 -> [tool match] corresponding_text_1
  const onSelectNode = (id: string) => {
    setSelectedNodeId(id);
    const blockId = doc.draft ? matchNodeToBlock(doc.draft, id) : null;
    setHighlightedBlockId(blockId);
    if (blockId) document.querySelector(`[data-block-id="${blockId}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  const openTool = (tool: Tool, focus: SpanSelection) => setPanel({ key: Date.now(), tool, focus });
  const closePanel = () => {
    setPanel(null);
    setSelection(null);
  };
  // a panel whose async work finishes after another panel was opened must not close the newer one
  const closePanelIf = (key: number) => () => {
    setPanel((p) => (p?.key === key ? null : p));
    setSelection(null);
  };

  const outline = doc.outline;
  const draft = doc.draft;
  const stale = outline && draft ? staleNodes(outline, draft) : [];
  const orphans = outline && draft ? orphanBlocks(outline, draft) : [];
  const staleBlockIds = new Set(
    draft && outline ? draft.blocks.filter((b) => stale.some((n) => n.id === b.nodeId)).map((b) => b.id) : [],
  );
  const pendingChanges = stale.length + orphans.length;

  const panelProps = panel && panel.tool !== "dependents" ? { focus: panel.focus, actions, updateDraft, onDone: closePanelIf(panel.key) } : null;

  return (
    <div className="app">
      <header>
        <h1>System X</h1>
        <nav className="tabs">
          <button className={mode === "plan" ? "on" : ""} onClick={() => setMode("plan")}>1 · Plan</button>
          <button className={mode === "write" ? "on" : ""} disabled={!draft} onClick={() => setMode("write")}>2 · Write</button>
        </nav>
        <span className="spacer" />
        {draft && mode === "write" && (
          <>
            <button className="small" disabled={!doc.draftVersions.length} onClick={actions.undoDraft}>
              Undo draft change ({doc.draftVersions.length})
            </button>
            <button className="small" onClick={() => navigator.clipboard.writeText(draftToText(draft))}>Copy draft</button>
          </>
        )}
        <button
          className="small"
          onClick={() => {
            if (confirm("Start over? This clears your text, outline and draft.")) {
              actions.reset();
              setMode("plan");
              setPanel(null);
            }
          }}
        >
          New
        </button>
      </header>

      <Status loading={draftStep.loading} error={draftStep.error} label={progress || "Writing draft…"} />

      {mode === "plan" || !draft || !outline ? (
        <PlanView doc={doc} actions={actions} onWriteDraft={writeDraft} drafting={draftStep.loading} />
      ) : (
        <div className="write">
          <section className="col outline-col">
            <div className="col-head">
              <h2>Outline</h2>
              {doc.outlineVersions.length > 0 && <button className="small" onClick={actions.undoOutline}>Undo</button>}
            </div>
            {pendingChanges > 0 && (
              <div className="banner">
                {pendingChanges} outline change{pendingChanges === 1 ? "" : "s"} not yet in the draft.
                <button className="primary small" disabled={draftStep.loading} onClick={() => draftStep.run(updateDraft)}>
                  Update draft
                </button>
              </div>
            )}
            <OutlineView
              outline={outline}
              draft={draft}
              selectedNodeId={selectedNodeId}
              onSelectNode={onSelectNode}
              onChange={(o) => actions.commitOutline(o)}
              onReviseDependents={(id) => setPanel({ key: Date.now(), tool: "dependents", nodeId: id })}
            />
          </section>

          <section className="col draft-col">
            <h2>Draft</h2>
            <p className="hint">Select text to work on it. Click a paragraph to find it in the outline.</p>
            <DraftView
              draft={draft}
              orphanIds={new Set(orphans.map((b) => b.id))}
              staleBlockIds={staleBlockIds}
              highlightedBlockId={highlightedBlockId}
              focus={panel && panel.tool !== "dependents" ? panel.focus : selection}
              onSelectSpan={onSelectSpan}
              onClickBlock={onClickBlock}
              onTool={openTool}
              onDirectEdit={(id, text) => actions.commitDraft((d) => (d ? replaceBlock(d, id, text) : d))}
            />
          </section>

          <section className="col assist-col">
            <div className="col-head">
              <h2>{panel ? (panel.tool === "dependents" ? "Update dependents" : TOOL_LABEL[panel.tool]) : "Assistant"}</h2>
              {panel && <button className="small" onClick={closePanel}>Close</button>}
            </div>
            {!panel && (
              <div className="hint">
                <p>Select a passage in the draft and choose:</p>
                <ul>
                  <li><b>Elaborate</b> — explore new aspects and points for it</li>
                  <li><b>Counterarguments</b> — add and address objections</li>
                  <li><b>Check fallacies</b> — find and fix reasoning flaws</li>
                  <li><b>Find evidence</b> — add support</li>
                  <li><b>Alternatives</b> — rephrase it</li>
                  <li><b>Refine</b> — rewrite its paragraph by instruction</li>
                  <li><b>Edit</b> — change it yourself</li>
                </ul>
                <p>In the outline, ⤵ on an item lets you change it and update the items that depend on it.</p>
              </div>
            )}
            {panel?.tool === "dependents" && <DependencyPanel key={panel.key} nodeId={panel.nodeId} actions={actions} onDone={closePanelIf(panel.key)} />}
            {panelProps && panel?.tool === "elaborate" && <ElaboratePanel key={panel.key} {...panelProps} />}
            {panelProps && panel?.tool === "counter" && <AddNodesPanel key={panel.key} {...panelProps} config={COUNTER} />}
            {panelProps && panel?.tool === "evidence" && <AddNodesPanel key={panel.key} {...panelProps} config={EVIDENCE} />}
            {panelProps && panel?.tool === "fallacy" && <FallacyPanel key={panel.key} {...panelProps} />}
            {panelProps && panel?.tool === "alternative" && <AlternativePanel key={panel.key} {...panelProps} />}
            {panelProps && panel?.tool === "refine" && <RefinePanel key={panel.key} {...panelProps} />}
          </section>
        </div>
      )}
    </div>
  );
}
