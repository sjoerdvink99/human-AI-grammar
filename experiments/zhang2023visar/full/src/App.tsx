import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "./api";
import { load, save, type Actions, type Panel, type Version } from "./state";
import type { Draft, Outline } from "./shared/types";
import { addNode, draftRequestItem, emptyOutline, sourceKey } from "./shared/outline";
import { emptyDraft, matchBlock, matchNode, mergeBlocks, replaceBlock as replaceBlockOp, staleIds } from "./shared/draft";
import { NotesEditor } from "./components/NotesEditor";
import { DraftEditor } from "./components/DraftEditor";
import { OutlineView } from "./components/OutlineView";
import { SidePanel } from "./components/SidePanel";

const MAX_VERSIONS = 30;

export default function App() {
  const initial = useMemo(load, []);
  const [notes, setNotes] = useState(initial.notes); // text
  const [outline, setOutlineState] = useState<Outline>(initial.outline);
  const [draft, setDraftState] = useState<Draft>(initial.draft);
  const [lazy, setLazy] = useState(initial.lazy);
  const [versions, setVersions] = useState<Version[]>(initial.versions);
  const [panel, setPanel] = useState<Panel>(null);
  const [pending, setPending] = useState<Set<string>>(new Set());
  const [errors, setErrors] = useState<string[]>([]);
  // Selection synchronisation (processes 15 and 16)
  const [selectedNode, setSelectedNode] = useState<string | null>(null); // outline_focus / corresponding_node
  const [selectedBlock, setSelectedBlock] = useState<string | null>(null); // text_focus / corresponding_text

  // Refs give async flows the latest state synchronously.
  const latest = useRef({ outline, draft });
  const pendingRef = useRef(new Set<string>());
  const failedRef = useRef(new Map<string, string>());

  useEffect(() => save({ notes, outline, draft, lazy, versions }), [notes, outline, draft, lazy, versions]);

  const pushVersion = useCallback((label: string) => {
    const snap: Version = { at: Date.now(), label, outline: latest.current.outline, draft: latest.current.draft };
    setVersions((v) => [snap, ...v].slice(0, MAX_VERSIONS));
  }, []);

  const setOutline = useCallback((f: (o: Outline) => Outline) => {
    const next = f(latest.current.outline);
    latest.current = { ...latest.current, outline: next };
    setOutlineState(next);
  }, []);

  const setDraft = useCallback((f: (d: Draft) => Draft, label?: string) => {
    const next = f(latest.current.draft);
    latest.current = { ...latest.current, draft: next };
    setDraftState(next);
    if (label) pushVersion(label);
  }, [pushVersion]);

  const reportError = (msg: string) => setErrors((e) => [...e.slice(-3), msg]);

  /** Processes 4/5/7/9/10: [tool compose] prompts -> [model generate]~ blocks -> [tool compose] draft. */
  const generate = useCallback(async (ids: string[], opts: { dependency?: boolean; label?: string } = {}) => {
    const o = latest.current.outline;
    const valid = ids.filter((id) => o.nodes[id]);
    if (!valid.length) return;
    const keys = new Map(valid.map((id) => [id, sourceKey(o.nodes[id])]));
    const items = valid.map((id) => draftRequestItem(o, id, opts.dependency));
    valid.forEach((id) => pendingRef.current.add(id));
    setPending(new Set(pendingRef.current));
    try {
      const res = await api.drafts(items);
      const ok = res.blocks.filter((b) => typeof b.text === "string") as { nodeId: string; text: string }[];
      for (const b of res.blocks) {
        if (b.error) {
          failedRef.current.set(b.nodeId, keys.get(b.nodeId) ?? "");
          reportError(`Draft for "${o.nodes[b.nodeId]?.text.slice(0, 40)}" failed: ${b.error}`);
        } else failedRef.current.delete(b.nodeId);
      }
      if (ok.length)
        setDraft(
          (d) => mergeBlocks(d, latest.current.outline, ok.map((b) => ({ ...b, sourceKey: keys.get(b.nodeId) }))),
          opts.label ?? "Generated draft",
        );
    } catch (e) {
      valid.forEach((id) => failedRef.current.set(id, keys.get(id)!));
      reportError(`Draft generation failed: ${(e as Error).message}`);
    } finally {
      valid.forEach((id) => pendingRef.current.delete(id));
      setPending(new Set(pendingRef.current));
    }
  }, [setDraft]);

  const stale = useMemo(() => staleIds(draft, outline), [draft, outline]);

  // Process 4 trigger: generation runs right after outline edits, unless Lazy mode is on.
  useEffect(() => {
    if (lazy) return;
    const t = setTimeout(() => {
      const o = latest.current.outline;
      const ids = staleIds(latest.current.draft, o).filter(
        (id) => !pendingRef.current.has(id) && failedRef.current.get(id) !== sourceKey(o.nodes[id]),
      );
      if (ids.length) generate(ids, { label: "Auto-generated after outline edit" });
    }, 1200);
    return () => clearTimeout(t);
  }, [outline, lazy, generate]);

  const manualGenerate = () => {
    failedRef.current.clear();
    generate(stale.filter((id) => !pendingRef.current.has(id)), { label: "Generated draft" });
  };

  const focus = useCallback((nodeId: string | null, from: "outline" | "text") => {
    if (from === "outline") {
      // Process 16: outline_focus -> [tool match] -> corresponding_text
      setSelectedNode(nodeId);
      const b = matchBlock(latest.current.draft, nodeId);
      setSelectedBlock(b);
      if (b) document.getElementById(`block-${b}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    } else {
      // Process 15: text_focus -> [tool match] -> corresponding_node
      setSelectedBlock(nodeId);
      const n = matchNode(latest.current.outline, nodeId);
      setSelectedNode(n);
      if (n) document.getElementById(`node-${n}`)?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "nearest" });
    }
  }, []);

  const actions: Actions = useMemo(
    () => ({
      setOutline: (f, label) => {
        setOutline(f);
        if (label) pushVersion(label);
      },
      replaceBlock: (nodeId, text, label) => setDraft((d) => replaceBlockOp(d, nodeId, text), label),
      generate,
      closePanel: () => setPanel(null),
      setPanel,
      focus,
      getLatest: () => latest.current,
    }),
    [setOutline, setDraft, generate, focus, pushVersion],
  );

  const restore = (i: number) => {
    const v = versions[i];
    if (!v) return;
    setOutline(() => v.outline);
    setDraft(() => v.draft);
    pushVersion(`Restored "${v.label}"`);
  };

  const newDocument = () => {
    if (!confirm("Start a new document? The current text, outline and draft will be cleared.")) return;
    setNotes("");
    setOutline(() => emptyOutline());
    setDraft(() => emptyDraft());
    setVersions([]);
    setPanel(null);
  };

  // Process 2: user_goal_1 -> [tool compose] -> outline_2 (a new unconnected node the writer then positions)
  const addUserGoal = (text: string) => {
    let newId = "";
    actions.setOutline((o) => {
      const r = addNode(o, text, "goal", null);
      newId = r.id;
      return r.outline;
    }, "Added writer goal");
    setSelectedNode(newId);
  };

  return (
    <div className="app">
      <header className="topbar">
        <h1>System X</h1>
        <span className="subtitle">argumentative writing planner</span>
        <div className="spacer" />
        <label className="toggle" title="In Lazy mode, drafts are only generated when you click Generate draft">
          <input type="checkbox" checked={lazy} onChange={(e) => setLazy(e.target.checked)} /> Lazy mode
        </label>
        <button className="primary" disabled={!stale.length || stale.every((id) => pending.has(id))} onClick={manualGenerate}>
          {pending.size ? `Generating ${pending.size}…` : `Generate draft${stale.length ? ` (${stale.length})` : ""}`}
        </button>
        <select
          value=""
          onChange={(e) => restore(Number(e.target.value))}
          disabled={!versions.length}
          title="Earlier versions of the outline and draft"
        >
          <option value="">Versions ({versions.length})</option>
          {versions.map((v, i) => (
            <option key={v.at + "-" + i} value={i}>
              {new Date(v.at).toLocaleTimeString()} — {v.label}
            </option>
          ))}
        </select>
        <button onClick={newDocument}>New</button>
      </header>
      {errors.length > 0 && (
        <div className="errors">
          {errors.map((e, i) => (
            <div key={i}>{e}</div>
          ))}
          <button onClick={() => setErrors([])}>Dismiss</button>
        </div>
      )}
      <main className="columns">
        <section className="col editor-col">
          <NotesEditor
            notes={notes}
            setNotes={setNotes}
            onRecommend={(argument) => setPanel({ type: "recommend", mode: "argument", argument })}
            onAddGoal={addUserGoal}
          />
          <DraftEditor
            outline={outline}
            draft={draft}
            pending={pending}
            selectedBlock={selectedBlock}
            actions={actions}
          />
        </section>
        <section className="col outline-col">
          <OutlineView
            outline={outline}
            draft={draft}
            pending={pending}
            selectedNode={selectedNode}
            actions={actions}
          />
        </section>
        <aside className="col panel-col">
          <SidePanel panel={panel} notes={notes} outline={outline} draft={draft} actions={actions} pending={pending} />
        </aside>
      </main>
    </div>
  );
}
