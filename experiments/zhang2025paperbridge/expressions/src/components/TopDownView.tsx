// Process 2: human specify (framework_1) → model_1 generate~ (candidates) → model_2 translate (embeddings)
//            → tool_2 evaluate (scores) → tool_2 select (sparks) → human select (topdown_perspective_1)
// Process 3 (refinement loop) is rendered by PerspectiveEditor once a perspective exists.
import { useState } from "react";
import { FRAMEWORKS, type Framework, type Perspective } from "../../shared/types.ts";
import { scoreCandidates, selectSparks } from "../analysis.ts";
import { post } from "../api.ts";
import { selectedPapers, type PerspectiveVersion, type Project, type SetProject } from "../project.ts";
import { Choice, Status, useStep } from "./common.tsx";
import PerspectiveCard from "./PerspectiveCard.tsx";
import PerspectiveEditor from "./PerspectiveEditor.tsx";

const embedText = (c: Perspective) =>
  `${c.title}. ${c.oneLiner} ${c.narrative} Themes: ${c.themes.map((t) => t.name).join("; ")}. Future: ${c.futureDirections.join("; ")}`;

export default function TopDownView({ project, setProject }: { project: Project; setProject: SetProject }) {
  const { busy, error, run } = useStep();
  const td = project.topdown;
  const papers = selectedPapers(project);
  const [showAll, setShowAll] = useState(false);
  const [choosing, setChoosing] = useState(td.history.length === 0);

  const setTd = (patch: Partial<Project["topdown"]>) => setProject((p) => ({ ...p, topdown: { ...p.topdown, ...patch } }));

  async function generate() {
    if (!td.framework) return;
    const framework = td.framework;
    let candidates: Perspective[] | undefined;
    candidates = await run("Drafting candidate perspectives…", async () => {
      // model_1 generate~
      const r = await post<{ candidates: Perspective[] }>("/api/topdown/candidates", {
        papers,
        intent: project.intent,
        framework,
      });
      setTd({ candidates: r.candidates, embeddings: [], scores: [], sparkIdx: [] });
      return r.candidates;
    });
    if (candidates) await embedAndSelect(candidates);
  }

  async function embedAndSelect(candidates: Perspective[]) {
    await run("Embedding candidates and picking diverse sparks…", async () => {
      // model_2 translate
      const { embeddings } = await post<{ embeddings: number[][] }>("/api/embed", { texts: candidates.map(embedText) });
      // tool_2 evaluate
      const scores = scoreCandidates(embeddings);
      // tool_2 select
      const sparkIdx = selectSparks(embeddings, scores, 3);
      setTd({ embeddings, scores, sparkIdx });
    });
  }

  function choose(i: number) {
    // human select → topdown_perspective_1
    const v: PerspectiveVersion = { perspective: td.candidates[i], origin: "spark", at: Date.now() };
    setTd({ history: [...td.history, v] });
    setChoosing(false);
  }

  const maxScore = Math.max(0.0001, ...td.scores);
  const hasPerspective = td.history.length > 0;

  return (
    <div className="view">
      <header className="view-head">
        <h1>Top-down perspective</h1>
        <p className="muted">
          Pick a framing. The model drafts many candidate stories for your {papers.length} papers; we keep the few that are most different
          from each other as <em>sparks</em>. Pick one and make it yours.
        </p>
      </header>

      {hasPerspective && !choosing ? (
        <section className="card">
          <PerspectiveEditor
            kind="topdown"
            history={td.history}
            papers={papers}
            onPush={(v) => setProject((p) => ({ ...p, topdown: { ...p.topdown, history: [...p.topdown.history, v] } }))}
          />
          <div className="row">
            <button className="ghost small" onClick={() => setChoosing(true)}>
              ← Back to sparks
            </button>
          </div>
        </section>
      ) : (
        <>
          <section className="card">
            <h3>Framework</h3>
            <Choice options={FRAMEWORKS} value={td.framework} onChange={(f: Framework) => setTd({ framework: f })} disabled={!!busy} />
            <div className="row">
              <button className="primary" disabled={!td.framework || !!busy} onClick={generate}>
                {td.candidates.length ? "↻ Regenerate candidates" : "✦ Generate candidates"}
              </button>
              {td.candidates.length > 0 && td.sparkIdx.length === 0 && !busy && (
                <button onClick={() => embedAndSelect(td.candidates)}>Retry spark selection</button>
              )}
              {hasPerspective && (
                <button className="ghost" onClick={() => setChoosing(false)}>
                  Back to my perspective →
                </button>
              )}
              <Status busy={busy} error={error} />
            </div>
          </section>

          {td.sparkIdx.length > 0 && (
            <section>
              <h3>Sparks</h3>
              <div className="spark-grid">
                {td.sparkIdx.map((i) => (
                  <div key={i} className="card spark">
                    <div className="score-line">
                      <span className="muted small">distinctiveness</span>
                      <div className="bar">
                        <div style={{ width: `${(td.scores[i] / maxScore) * 100}%` }} />
                      </div>
                      <span className="small">{td.scores[i].toFixed(2)}</span>
                    </div>
                    <PerspectiveCard p={td.candidates[i]} papers={papers} />
                    <button className="primary" onClick={() => choose(i)}>
                      Use this perspective
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {td.candidates.length > 0 && (
            <section className="card">
              <button className="ghost small" onClick={() => setShowAll(!showAll)}>
                {showAll ? "Hide" : "Show"} all {td.candidates.length} candidates and their scores
              </button>
              {showAll && (
                <table className="cand-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Candidate</th>
                      <th>Distinctiveness</th>
                      <th>Spark</th>
                    </tr>
                  </thead>
                  <tbody>
                    {td.candidates.map((c, i) => (
                      <tr key={i} className={td.sparkIdx.includes(i) ? "spark-row" : ""}>
                        <td>{i + 1}</td>
                        <td>
                          <strong>{c.title}</strong>
                          <div className="small muted">{c.oneLiner}</div>
                        </td>
                        <td>
                          {td.scores[i] !== undefined ? (
                            <div className="score-line">
                              <div className="bar">
                                <div style={{ width: `${(td.scores[i] / maxScore) * 100}%` }} />
                              </div>
                              <span className="small">{td.scores[i].toFixed(2)}</span>
                            </div>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td>{td.sparkIdx.includes(i) ? "✦" : ""}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
