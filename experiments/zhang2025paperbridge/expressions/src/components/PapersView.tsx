// Process 1: tool_1 execute → model_1 assign → human modify (topics) → human select (papers)
import { useMemo, useState } from "react";
import type { Paper, PaperTopics } from "../../shared/types.ts";
import { post } from "../api.ts";
import type { Project, SetProject } from "../project.ts";
import { Status, useStep } from "./common.tsx";

const INTENT_EXAMPLES = ["Faculty job talk", "Research statement", "Grant proposal overview", "PhD thesis introduction"];

export default function PapersView({ project, setProject, onDone }: { project: Project; setProject: SetProject; onDone: () => void }) {
  const { busy, error, run } = useStep();
  const [url, setUrl] = useState(project.scholarUrl);
  const [intent, setIntent] = useState(project.intent);
  const [filterTopic, setFilterTopic] = useState<string | null>(null);

  async function fetchAndTag() {
    await run("Fetching publications…", async () => {
      // tool_1 execute
      const { papers } = await post<{ papers: Paper[] }>("/api/fetch-papers", { scholarUrl: url });
      setProject((p) => ({
        ...p,
        scholarUrl: url,
        intent,
        papers,
        paperTopics: null,
        paperTopicsOriginal: null,
        selectedPaperIds: [],
        selectionConfirmed: false,
      }));
      await tag(papers, intent);
    });
  }

  async function tag(papers: Paper[], intentText: string) {
    await run("Assigning topics to papers…", async () => {
      // model_1 assign
      const { paperTopics } = await post<{ paperTopics: PaperTopics }>("/api/assign-topics", { papers, intent: intentText });
      setProject((p) => ({ ...p, paperTopics, paperTopicsOriginal: paperTopics }));
    });
  }

  const pt = project.paperTopics;
  const papers = project.papers ?? [];
  const selected = new Set(project.selectedPaperIds);
  const visible = useMemo(
    () => (filterTopic && pt ? papers.filter((x) => pt.assignments[x.id]?.includes(filterTopic)) : papers),
    [papers, pt, filterTopic],
  );

  // ---- human modify: paper_topics_1 → paper_topics_2 ----
  const updateTopics = (fn: (t: PaperTopics) => PaperTopics) =>
    setProject((p) => (p.paperTopics ? { ...p, paperTopics: fn(p.paperTopics), selectionConfirmed: false } : p));
  const renameTopic = (old: string, name: string) => {
    name = name.trim();
    if (!name || name === old) return;
    updateTopics((t) => ({
      topics: [...new Set(t.topics.map((x) => (x === old ? name : x)))],
      assignments: Object.fromEntries(
        Object.entries(t.assignments).map(([k, v]) => [k, [...new Set(v.map((x) => (x === old ? name : x)))]]),
      ),
    }));
    if (filterTopic === old) setFilterTopic(name);
  };
  const deleteTopic = (name: string) => {
    updateTopics((t) => ({
      topics: t.topics.filter((x) => x !== name),
      assignments: Object.fromEntries(Object.entries(t.assignments).map(([k, v]) => [k, v.filter((x) => x !== name)])),
    }));
    if (filterTopic === name) setFilterTopic(null);
  };
  const addTopic = () => {
    const name = prompt("New topic name")?.trim();
    if (name) updateTopics((t) => ({ ...t, topics: t.topics.includes(name) ? t.topics : [...t.topics, name] }));
  };
  const toggleTag = (paperId: string, topic: string) =>
    updateTopics((t) => {
      const cur = t.assignments[paperId] ?? [];
      return {
        ...t,
        assignments: { ...t.assignments, [paperId]: cur.includes(topic) ? cur.filter((x) => x !== topic) : [...cur, topic] },
      };
    });

  // ---- human select: papers → selected_papers_1 ----
  const setSel = (ids: string[]) => setProject((p) => ({ ...p, selectedPaperIds: ids, selectionConfirmed: false }));
  const togglePaper = (id: string) =>
    setSel(selected.has(id) ? project.selectedPaperIds.filter((x) => x !== id) : [...project.selectedPaperIds, id]);
  const selectVisible = () => setSel([...new Set([...project.selectedPaperIds, ...visible.map((v) => v.id)])]);

  const topicCount = (t: string) => (pt ? Object.values(pt.assignments).filter((v) => v.includes(t)).length : 0);
  const modified = pt && project.paperTopicsOriginal && JSON.stringify(pt) !== JSON.stringify(project.paperTopicsOriginal);

  return (
    <div className="view">
      <header className="view-head">
        <h1>Your publications</h1>
        <p className="muted">Point to a scholar profile and say what the perspective is for. We fetch your papers and suggest topics; you fix the topics and choose which papers to build the story from.</p>
      </header>

      <section className="card">
        <div className="form-grid">
          <label>
            <span>Scholar profile URL</span>
            <input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://scholar.google.com/citations?user=… (or Semantic Scholar / DBLP, or 'demo')"
            />
          </label>
          <label>
            <span>Intent — what will this perspective be used for?</span>
            <textarea rows={2} value={intent} onChange={(e) => {
                const v = e.target.value;
                setIntent(v);
                setProject((p) => ({ ...p, intent: v }));
              }} placeholder="e.g. a 45-minute faculty job talk for HCI departments" />
            <div className="chips">
              {INTENT_EXAMPLES.map((x) => (
                <button key={x} className="chip" onClick={() => {
                  setIntent(x);
                  setProject((p) => ({ ...p, intent: x }));
                }}>
                  {x}
                </button>
              ))}
            </div>
          </label>
        </div>
        <div className="row">
          <button className="primary" disabled={!!busy || !url.trim() || !intent.trim()} onClick={fetchAndTag}>
            {papers.length ? "Re-fetch & re-tag" : "Fetch papers"}
          </button>
          {papers.length > 0 && !pt && !busy && (
            <button onClick={() => tag(papers, project.intent)}>Retry topic tagging</button>
          )}
          <Status busy={busy} error={error} />
        </div>
      </section>

      {papers.length > 0 && (
        <div className="papers-layout">
          <section className="card topics-panel">
            <div className="row between">
              <h3>Topics {modified && <span className="badge">edited</span>}</h3>
              <button className="ghost small" onClick={addTopic} disabled={!pt}>
                + topic
              </button>
            </div>
            {!pt && <p className="muted small">Topics appear here once tagged.</p>}
            {pt && (
              <>
                <p className="muted small">Click a name to rename. Click a topic to filter the list.</p>
                <ul className="topic-list">
                  <li className={filterTopic === null ? "active" : ""} onClick={() => setFilterTopic(null)}>
                    <span>All papers</span>
                    <span className="count">{papers.length}</span>
                  </li>
                  {pt.topics.map((t) => (
                    <li key={t} className={filterTopic === t ? "active" : ""} onClick={() => setFilterTopic(t)}>
                      <span
                        contentEditable
                        suppressContentEditableWarning
                        className="editable"
                        onClick={(e) => e.stopPropagation()}
                        onBlur={(e) => renameTopic(t, e.currentTarget.textContent ?? "")}
                        onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), e.currentTarget.blur())}
                      >
                        {t}
                      </span>
                      <span className="count">{topicCount(t)}</span>
                      <button
                        className="icon"
                        title="Delete topic"
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteTopic(t);
                        }}
                      >
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
                {modified && (
                  <button className="ghost small" onClick={() => updateTopics(() => project.paperTopicsOriginal!)}>
                    Revert to suggested topics
                  </button>
                )}
              </>
            )}
          </section>

          <section className="card papers-panel">
            <div className="row between">
              <h3>
                {selected.size} of {papers.length} papers selected
              </h3>
              <div className="row">
                <button className="ghost small" onClick={selectVisible}>
                  Select {filterTopic ? `“${filterTopic}”` : "all"}
                </button>
                <button className="ghost small" onClick={() => setSel([])}>
                  Clear
                </button>
              </div>
            </div>
            <ul className="paper-list">
              {visible.map((paper) => (
                <li key={paper.id} className={selected.has(paper.id) ? "sel" : ""}>
                  <input type="checkbox" checked={selected.has(paper.id)} onChange={() => togglePaper(paper.id)} />
                  <div className="paper-body">
                    <div className="paper-title" onClick={() => togglePaper(paper.id)}>
                      {paper.title}
                    </div>
                    <div className="muted small">
                      {paper.venue} {paper.year ?? ""} · {paper.citations} cites
                      {paper.url && (
                        <>
                          {" · "}
                          <a href={paper.url} target="_blank" rel="noreferrer">
                            link
                          </a>
                        </>
                      )}
                    </div>
                    {pt && (
                      <div className="tags">
                        {pt.topics.map((t) => {
                          const on = pt.assignments[paper.id]?.includes(t);
                          return (
                            <button
                              key={t}
                              className={`tag ${on ? "on" : "off"}`}
                              title={on ? "Remove topic" : "Add topic"}
                              onClick={() => toggleTag(paper.id, t)}
                            >
                              {t}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            <div className="row sticky-foot">
              <button
                className="primary"
                disabled={selected.size < 2}
                onClick={() => {
                  setProject((p) => ({ ...p, selectionConfirmed: true }));
                  onDone();
                }}
              >
                Use {selected.size} selected papers →
              </button>
              {selected.size < 2 && <span className="muted small">Select at least two papers.</span>}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
