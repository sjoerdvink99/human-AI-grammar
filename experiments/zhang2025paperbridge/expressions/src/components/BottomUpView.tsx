// Process 4: human specify (framework_2) → human assign (paper_grouping_1) → model_1 generate~ (bottomup_perspective_1)
// Process 5 (refinement loop) is rendered by PerspectiveEditor once a perspective exists.
import { useState, type DragEvent } from "react";
import { FRAMEWORKS, type Framework, type PaperGrouping, type Perspective } from "../../shared/types.ts";
import { post } from "../api.ts";
import { selectedPapers, type Project, type SetProject } from "../project.ts";
import { Choice, Status, useStep } from "./common.tsx";
import PerspectiveEditor from "./PerspectiveEditor.tsx";

const UNGROUPED = -1;

export default function BottomUpView({ project, setProject }: { project: Project; setProject: SetProject }) {
  const { busy, error, run } = useStep();
  const bu = project.bottomup;
  const papers = selectedPapers(project);
  const groups = bu.grouping.groups;
  const [dragId, setDragId] = useState<string | null>(null);
  const [editingGroups, setEditingGroups] = useState(bu.history.length === 0);

  const setBu = (patch: Partial<Project["bottomup"]>) => setProject((p) => ({ ...p, bottomup: { ...p.bottomup, ...patch } }));
  const setGroups = (g: PaperGrouping["groups"]) => setBu({ grouping: { groups: g } });

  // human assign: move a paper to a group (or back to ungrouped)
  function assign(paperId: string, target: number) {
    setGroups(
      groups.map((g, i) => ({
        ...g,
        paperIds: i === target ? [...g.paperIds.filter((x) => x !== paperId), paperId] : g.paperIds.filter((x) => x !== paperId),
      })),
    );
  }
  const groupOf = (id: string) => groups.findIndex((g) => g.paperIds.includes(id));
  const ungrouped = papers.filter((p) => groupOf(p.id) === UNGROUPED);
  const topicsOf = (id: string) => project.paperTopics?.assignments[id] ?? [];

  async function generate() {
    if (!bu.framework) return;
    await run("Writing a perspective from your groups…", async () => {
      // model_1 generate~
      const { perspective } = await post<{ perspective: Perspective }>("/api/bottomup/generate", {
        papers,
        intent: project.intent,
        framework: bu.framework,
        grouping: bu.grouping,
      });
      setProject((p) => ({
        ...p,
        bottomup: { ...p.bottomup, history: [...p.bottomup.history, { perspective, origin: "generated", at: Date.now() }] },
      }));
      setEditingGroups(false);
    });
  }

  const nonEmpty = groups.filter((g) => g.paperIds.length > 0).length;

  const PaperCard = ({ id }: { id: string }) => {
    const p = papers.find((x) => x.id === id)!;
    return (
      <div className="group-paper" draggable onDragStart={() => setDragId(id)} onDragEnd={() => setDragId(null)}>
        <div className="small paper-title">{p.title}</div>
        <div className="row between">
          <span className="muted tiny">
            {p.year ?? ""} {topicsOf(id).slice(0, 2).join(" · ")}
          </span>
          <select value={groupOf(id)} onChange={(e) => assign(id, Number(e.target.value))}>
            <option value={UNGROUPED}>Ungrouped</option>
            {groups.map((g, i) => (
              <option key={i} value={i}>
                {g.name}
              </option>
            ))}
          </select>
        </div>
      </div>
    );
  };

  const dropProps = (target: number) => ({
    onDragOver: (e: DragEvent) => e.preventDefault(),
    onDrop: () => dragId && assign(dragId, target),
  });

  return (
    <div className="view">
      <header className="view-head">
        <h1>Bottom-up perspective</h1>
        <p className="muted">Group your papers the way you see them. The model writes a perspective whose themes follow your groups.</p>
      </header>

      {bu.history.length > 0 && !editingGroups ? (
        <section className="card">
          <PerspectiveEditor
            kind="bottomup"
            history={bu.history}
            papers={papers}
            onPush={(v) => setProject((p) => ({ ...p, bottomup: { ...p.bottomup, history: [...p.bottomup.history, v] } }))}
          />
          <button className="ghost small" onClick={() => setEditingGroups(true)}>
            ← Back to grouping
          </button>
        </section>
      ) : (
        <>
          <section className="card">
            <h3>Framework</h3>
            <Choice options={FRAMEWORKS} value={bu.framework} onChange={(f: Framework) => setBu({ framework: f })} disabled={!!busy} />
          </section>

          <section className="card">
            <div className="row between">
              <h3>Group your papers</h3>
              <button className="ghost small" onClick={() => setGroups([...groups, { name: `Group ${String.fromCharCode(65 + groups.length)}`, paperIds: [] }])}>
                + group
              </button>
            </div>
            <p className="muted small">Drag papers into groups, or use the menu on each paper. Rename groups by editing their titles.</p>
            <div className="board">
              <div className="column ungrouped" {...dropProps(UNGROUPED)}>
                <div className="column-head">
                  <strong>Ungrouped</strong> <span className="count">{ungrouped.length}</span>
                </div>
                {ungrouped.map((p) => (
                  <PaperCard key={p.id} id={p.id} />
                ))}
              </div>
              {groups.map((g, gi) => (
                <div key={gi} className="column" {...dropProps(gi)}>
                  <div className="column-head">
                    <input
                      value={g.name}
                      onChange={(e) => setGroups(groups.map((x, i) => (i === gi ? { ...x, name: e.target.value } : x)))}
                    />
                    <span className="count">{g.paperIds.length}</span>
                    <button className="icon" title="Remove group" onClick={() => setGroups(groups.filter((_, i) => i !== gi))}>
                      ×
                    </button>
                  </div>
                  {g.paperIds
                    .filter((id) => papers.some((p) => p.id === id))
                    .map((id) => (
                      <PaperCard key={id} id={id} />
                    ))}
                </div>
              ))}
            </div>
            <div className="row">
              <button className="primary" disabled={!bu.framework || nonEmpty === 0 || !!busy} onClick={generate}>
                ✦ {bu.history.length ? "Regenerate" : "Generate"} perspective
              </button>
              {bu.history.length > 0 && (
                <button className="ghost" onClick={() => setEditingGroups(false)}>
                  Back to my perspective →
                </button>
              )}
              {ungrouped.length > 0 && nonEmpty > 0 && <span className="muted small">{ungrouped.length} ungrouped papers will be left out.</span>}
              <Status busy={busy} error={error} />
            </div>
          </section>
        </>
      )}
    </div>
  );
}
