// Process 2 — Top-Down Narrative Exploration:
// human specify (framework) → model_1 generate~ → model_2 translate → tool_2 evaluate → tool_2 select → human select (spark).
// Then process 3 (PerspectiveEditor) and process 6 (MakeSlide).
import { useState } from "react";
import { FRAMEWORK_INFO, type CandidateScore } from "../../../shared/types.ts";
import { exploreTopDown } from "../api.ts";
import { selectedPapers, useApp } from "../state.tsx";
import { FrameworkPicker } from "../components/FrameworkPicker.tsx";
import { MiniDiagram } from "../components/MiniDiagram.tsx";
import { PerspectiveEditor } from "../components/PerspectiveEditor.tsx";
import { MakeSlide } from "../components/MakeSlide.tsx";
import { Busy, ErrorBox } from "../components/Status.tsx";

const STAGES = ["generate", "translate", "evaluate", "select"] as const;
const STAGE_LABEL = { generate: "Draft candidates", translate: "Embed", evaluate: "Score", select: "Pick top 4" };

function ScoreBars({ s }: { s: CandidateScore }) {
  const rows: [string, number, string][] = [
    ["Coverage", s.coverage, "share of selected papers placed in exactly one theme"],
    ["Coherence", s.coherence, "papers are close to their theme"],
    ["Distinct", s.distinctiveness, "themes differ from each other"],
    ["Grounded", s.grounding, "contribution follows from the themes"],
  ];
  return (
    <div className="scores">
      {rows.map(([k, v, tip]) => (
        <div key={k} className="score-row" title={tip}>
          <span>{k}</span>
          <div className="bar"><div style={{ width: `${Math.round(v * 100)}%` }} /></div>
          <span className="num-val">{Math.round(v * 100)}</span>
        </div>
      ))}
    </div>
  );
}

export function TopDownView({ goSlides }: { goSlides: () => void }) {
  const { state, dispatch } = useApp();
  const [stage, setStage] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const papers = selectedPapers(state);

  async function explore() {
    setError(null);
    setStage("generate");
    setMessage("Language model is drafting candidate perspectives…");
    try {
      const r = await exploreTopDown(papers, state.intent, state.framework, (st, msg) => {
        setStage(st);
        setMessage(msg);
      });
      dispatch({
        type: "set",
        patch: { sparks: r.sparks, sparksMeta: { candidateCount: r.candidateCount, embeddingMethod: r.embedding.method, axes: r.embedding.axes } },
      });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setStage(null);
    }
  }

  const chosenId = state.topdownPerspective?.history[0]?.perspective.id;

  return (
    <div className="view">
      <h2>2 · Top-down: let the system suggest narratives</h2>
      <p className="muted">{papers.length} selected papers. Choose a narrative framework, then ask for suggestions.</p>
      <FrameworkPicker value={state.framework} onChange={(framework) => dispatch({ type: "set", patch: { framework } })} />
      <div className="row">
        {stage ? (
          <div className="pipeline">
            {STAGES.map((s) => (
              <span key={s} className={`step ${s === stage ? "on" : STAGES.indexOf(s) < STAGES.indexOf(stage as never) ? "done" : ""}`}>
                {STAGE_LABEL[s]}
              </span>
            ))}
            <Busy message={message} />
          </div>
        ) : (
          <button className="primary" disabled={papers.length < 2} onClick={explore}>
            {state.sparks.length ? "↻ Suggest new perspectives" : "Suggest perspectives"} ({FRAMEWORK_INFO[state.framework].label})
          </button>
        )}
      </div>
      {error && <ErrorBox error={error} onRetry={explore} />}

      {state.sparks.length > 0 && (
        <>
          <p className="muted">
            Top {state.sparks.length} of {state.sparksMeta?.candidateCount} candidates, ranked by score and diversity
            {state.sparksMeta?.embeddingMethod === "lexical-fallback" ? " (embedding model unavailable — lexical fallback used)" : ""}.
          </p>
          <div className="sparks">
            {state.sparks.map(({ perspective, score }, i) => (
              <article key={perspective.id} className={`card spark ${chosenId === perspective.id ? "chosen" : ""}`}>
                <header className="row between">
                  <strong>Perspective {i + 1}</strong>
                  <span className="badge">{Math.round(score.total * 100)}</span>
                </header>
                <p className="contrib">{perspective.contribution}</p>
                <MiniDiagram framework={perspective.framework} labels={perspective.clusters.map((c) => c.theme)} height={100} />
                <ol className="themes">
                  {perspective.clusters.map((c) => (
                    <li key={c.id}>
                      <strong>{c.theme}</strong> <span className="muted">({c.paperIds.length})</span>
                    </li>
                  ))}
                </ol>
                <ScoreBars s={score} />
                <button
                  className={chosenId === perspective.id ? "" : "primary"}
                  onClick={() => {
                    if (state.topdownPerspective && !confirm("Replace your current top-down perspective (and its edit history)?")) return;
                    dispatch({ type: "pickPerspective", mode: "topdown", perspective, label: "suggested" });
                  }}
                >
                  {chosenId === perspective.id ? "Chosen ✓" : "Use this perspective"}
                </button>
              </article>
            ))}
          </div>
        </>
      )}

      {state.topdownPerspective && <PerspectiveEditor mode="topdown" actions={<MakeSlide mode="topdown" onDone={goSlides} />} />}
    </div>
  );
}
