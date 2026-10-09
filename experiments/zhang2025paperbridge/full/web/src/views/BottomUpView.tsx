// Process 4 — Bottom-Up Narrative Exploration:
// human specify (framework) → human assign (paper_grouping via drag & drop) → model_1 generate~ (bottomup_perspective).
// Then process 5 (PerspectiveEditor), process 7 (MakeSlide) and process 8 (Rationale).
import { useState } from "react";
import { FRAMEWORK_INFO, type PaperGroup } from "../../../shared/types.ts";
import { generateBottomUp } from "../api.ts";
import { selectedPapers, useApp } from "../state.tsx";
import { FrameworkPicker } from "../components/FrameworkPicker.tsx";
import { PALETTE } from "../components/MiniDiagram.tsx";
import { PerspectiveEditor } from "../components/PerspectiveEditor.tsx";
import { MakeSlide } from "../components/MakeSlide.tsx";
import { Busy, ErrorBox } from "../components/Status.tsx";

export function BottomUpView({ goSlides, goRationale }: { goSlides: () => void; goRationale: () => void }) {
  const { state, dispatch } = useApp();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);
  const papers = selectedPapers(state);
  const valid = new Set(papers.map((p) => p.id));
  const groups = state.paperGrouping.map((g) => ({ ...g, paperIds: g.paperIds.filter((id) => valid.has(id)) }));
  const grouped = new Set(groups.flatMap((g) => g.paperIds));
  const ungrouped = papers.filter((p) => !grouped.has(p.id));
  const title = (id: string) => papers.find((p) => p.id === id)?.title ?? id;
  const info = FRAMEWORK_INFO[state.framework];
  const nonEmpty = groups.filter((g) => g.paperIds.length > 0).length;

  const setGroups = (g: PaperGroup[]) => dispatch({ type: "set", patch: { paperGrouping: g } });
  const move = (paperId: string, to: string | null) =>
    setGroups(groups.map((g) => ({ ...g, paperIds: g.id === to ? [...g.paperIds.filter((x) => x !== paperId), paperId] : g.paperIds.filter((x) => x !== paperId) })));
  const moveGroup = (i: number, d: number) => {
    const g = [...groups];
    const j = i + d;
    if (j < 0 || j >= g.length) return;
    [g[i], g[j]] = [g[j], g[i]];
    setGroups(g);
  };

  async function suggest() {
    setError(null);
    setBusy(true);
    try {
      const perspective = await generateBottomUp(papers, state.intent, state.framework, groups);
      if (state.bottomupPerspective && !confirm("Replace your current bottom-up perspective (and its edit history)?")) return;
      dispatch({ type: "pickPerspective", mode: "bottomup", perspective, label: "from your groups" });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const drop = (to: string | null) => ({
    onDragOver: (e: React.DragEvent) => {
      e.preventDefault();
      setDragOver(to ?? "none");
    },
    onDragLeave: () => setDragOver(null),
    onDrop: (e: React.DragEvent) => {
      setDragOver(null);
      const id = e.dataTransfer.getData("text/paper");
      if (id) move(id, to);
    },
  });
  const chip = (id: string) => (
    <li key={id} className="paper-chip" draggable onDragStart={(e) => e.dataTransfer.setData("text/paper", id)}>
      <span>{title(id)}</span>
    </li>
  );

  return (
    <div className="view">
      <h2>2 · Bottom-up: build the narrative from your own groupings</h2>
      <FrameworkPicker value={state.framework} onChange={(framework) => dispatch({ type: "set", patch: { framework } })} />
      <p className="muted">
        Drag papers into groups in the order of your {info.label.toLowerCase()} narrative
        {state.framework === "coordinate" ? " (group 1 is the core)" : ""}. Use {info.minClusters}–{info.maxClusters} groups. A working label is optional.
      </p>
      <div className="group-board">
        <div className={`card tray ${dragOver === "none" ? "drag" : ""}`} {...drop(null)}>
          <strong>Ungrouped ({ungrouped.length})</strong>
          <ul className="paper-list">{ungrouped.map((p) => chip(p.id))}</ul>
        </div>
        <div className="groups">
          {groups.map((g, i) => (
            <div key={g.id} className={`card group ${dragOver === g.id ? "drag" : ""}`} style={{ borderColor: PALETTE[i % PALETTE.length] }} {...drop(g.id)}>
              <div className="field-head">
                <span className="num" style={{ background: PALETTE[i % PALETTE.length] }}>{i + 1}</span>
                <input className="theme" placeholder="working label (optional)" value={g.label}
                  onChange={(e) => setGroups(groups.map((x) => (x.id === g.id ? { ...x, label: e.target.value } : x)))} />
                <button className="icon" title="Move earlier" onClick={() => moveGroup(i, -1)}>↑</button>
                <button className="icon" title="Move later" onClick={() => moveGroup(i, 1)}>↓</button>
                <button className="icon" title="Remove group" onClick={() => setGroups(groups.filter((x) => x.id !== g.id))}>✕</button>
              </div>
              <ul className="paper-list">{g.paperIds.map(chip)}</ul>
              {g.paperIds.length === 0 && <p className="muted drop-hint">Drop papers here</p>}
            </div>
          ))}
          <button onClick={() => setGroups([...groups, { id: `g_${Date.now()}`, label: "", paperIds: [] }])}>+ Add group</button>
        </div>
      </div>
      <div className="row">
        {busy ? <Busy message="Language model is writing themes and a contribution for your groups…" /> : (
          <button className="primary" disabled={nonEmpty === 0} onClick={suggest}>
            {state.bottomupPerspective ? "↻ Suggest again from my groups" : "Suggest narrative for my groups"}
          </button>
        )}
        {nonEmpty > 0 && (nonEmpty < info.minClusters || nonEmpty > info.maxClusters) && (
          <span className="warn">The {info.label} framework works best with {info.minClusters}–{info.maxClusters} groups.</span>
        )}
      </div>
      {error && <ErrorBox error={error} onRetry={suggest} />}
      {state.bottomupPerspective && (
        <PerspectiveEditor
          mode="bottomup"
          actions={
            <>
              <button onClick={goRationale}>Develop rationale →</button>
              <MakeSlide mode="bottomup" onDone={goSlides} />
            </>
          }
        />
      )}
    </div>
  );
}
