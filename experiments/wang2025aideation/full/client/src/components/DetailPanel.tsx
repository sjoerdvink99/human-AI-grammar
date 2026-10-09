// Detail panel for the opened idea (idea_1 + idea_description_1 + keywords_1*), process 3.
// Hosts process 4 (keyword → reference search), 5 (combine), 6 (refine by instruction), 7 (related scene).
import { useEffect, useRef, useState } from "react";
import { COUNTS, KEYWORD_FACETS } from "../../../shared/types.ts";
import { useApp } from "../App.tsx";
import { api } from "../api.ts";
import { paintIdea, reextract, runPipeline } from "../pipeline.ts";
import type { Idea } from "../state.ts";
import { CreativityControl, ScoreBadge, useCreativeScores } from "./CreativityControl.tsx";

type Tab = "references" | "refine" | "next";

export function DetailPanel({ idea }: { idea: Idea }) {
  const { state, dispatch } = useApp();
  const [tab, setTab] = useState<Tab>("references");
  const searchKeyword = state.references?.keyword;

  // Process 4: [human select] keyword → [tool execute] search
  async function searchKeywordClick(keyword: string) {
    setTab("references");
    dispatch({ type: "setReferences", refs: { keyword, images: [], nextOffset: 0, loading: true } });
    try {
      const page = await api.search(keyword, 0);
      dispatch({ type: "appendReferences", keyword, images: page.images, nextOffset: page.nextOffset });
    } catch (e) {
      dispatch({ type: "setReferences", refs: { keyword, images: [], nextOffset: null, loading: false, error: (e as Error).message } });
    }
  }

  return (
    <aside className="panel detail-panel">
      <div className="detail-head">
        <h2>{idea.title}</h2>
        <button className="ghost small" onClick={() => dispatch({ type: "selectIdea", id: undefined })} title="Close">
          ×
        </button>
      </div>
      <div className="detail-image">
        {idea.imageUrl ? <img src={idea.imageUrl} alt={idea.title} /> : <div className={idea.imageStatus === "pending" ? "shimmer fill" : "thumb-error"}>{idea.imageStatus === "error" && "Image failed"}</div>}
      </div>
      <div className="row gap">
        <ScoreBadge score={idea.creativeScore} />
        <button className="ghost small" disabled={idea.imageStatus === "pending"} onClick={() => paintIdea(dispatch, idea.id, idea.description, idea.keywords)}>
          ↻ Regenerate image
        </button>
        {idea.imageUrl && (
          <a className="ghost small button" href={idea.imageUrl} download={`${idea.title}.svg`}>
            Download
          </a>
        )}
      </div>
      <p className="description">{idea.description}</p>

      <div className="keywords">
        <div className="field-label">Keywords — click one to search references</div>
        {idea.keywordsStatus === "pending" && <div className="muted small">Extracting keywords…</div>}
        {idea.keywordsStatus === "error" && (
          <div className="error small">
            Keyword extraction failed.{" "}
            <button className="link small" onClick={() => reextract(dispatch, idea)}>
              Retry
            </button>
          </div>
        )}
        {idea.keywords &&
          KEYWORD_FACETS.map((f) => (
            <div key={f.key} className="facet">
              <span className="facet-label">{f.label}</span>
              <span className="chips">
                {idea.keywords![f.key].map((k) => (
                  <button key={k} className={`chip ${searchKeyword === k ? "active" : ""}`} onClick={() => searchKeywordClick(k)}>
                    {k}
                  </button>
                ))}
              </span>
            </div>
          ))}
      </div>

      <div className="tabs">
        <button className={tab === "references" ? "active" : ""} onClick={() => setTab("references")}>
          References
        </button>
        <button className={tab === "refine" ? "active" : ""} onClick={() => setTab("refine")}>
          Refine by instruction
        </button>
        <button className={tab === "next" ? "active" : ""} onClick={() => setTab("next")}>
          Related scene
        </button>
      </div>
      {tab === "references" && <ReferencesTab idea={idea} />}
      {tab === "refine" && <RefineTab idea={idea} />}
      {tab === "next" && <NextSceneTab idea={idea} />}
    </aside>
  );
}

/** Process 4 results (infinite scroll) + process 5 ([human select] reference → combine). */
function ReferencesTab({ idea }: { idea: Idea }) {
  const { state, dispatch } = useApp();
  const scoresFor = useCreativeScores();
  const refs = state.references;
  const sentinel = useRef<HTMLDivElement>(null);
  const picked = refs?.images.find((i) => i.id === state.pickedReferenceId);

  async function loadMore() {
    if (!refs || refs.loading || refs.nextOffset == null || refs.images.length === 0) return;
    const keyword = refs.keyword;
    dispatch({ type: "setReferences", refs: { ...refs, loading: true } });
    try {
      const page = await api.search(keyword, refs.nextOffset);
      dispatch({ type: "appendReferences", keyword, images: page.images, nextOffset: page.nextOffset });
    } catch (e) {
      dispatch({ type: "setReferences", refs: { ...refs, loading: false, error: (e as Error).message } });
    }
  }

  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver((entries) => entries[0].isIntersecting && void loadMore(), { rootMargin: "200px" });
    io.observe(el);
    return () => io.disconnect();
  });

  function combine() {
    if (!refs || !picked) return;
    const creativeScores = scoresFor(COUNTS.combine);
    const searchKeyword = refs.keyword;
    // Process 5: [model_1 translate] → [model_5 modify] → [model_3 extract] → [model_4 generate]
    void runPipeline(dispatch, {
      kind: "combine",
      input: { parentIdeaId: idea.id, searchKeyword, referenceImage: picked, creativeScores },
      caption: async () => ({ field: "referenceCaption", caption: (await api.caption({ url: picked.fullUrl })).caption }),
      describe: (referenceCaption) =>
        api.combine({ ideaDescription: idea.description, searchKeyword, referenceCaption: referenceCaption!, creativeScores }).then((r) => r.descriptions),
    });
    dispatch({ type: "pickReference", id: undefined });
  }

  if (!refs) return <div className="muted small tab-body">Click a keyword above to search for reference images.</div>;
  return (
    <div className="tab-body">
      <div className="row between">
        <span className="small">
          Results for <b>“{refs.keyword}”</b> · {refs.images.length} images
        </span>
      </div>
      {picked && (
        <div className="combine-bar">
          <img src={picked.thumbUrl} alt="" />
          <div className="grow">
            <div className="small">Combine this reference with “{idea.title}” on “{refs.keyword}”</div>
            <CreativityControl n={COUNTS.combine} compact />
          </div>
          <button className="primary" onClick={combine}>
            Combine ({COUNTS.combine})
          </button>
        </div>
      )}
      {refs.error && <div className="error small">{refs.error}</div>}
      {!refs.loading && refs.images.length === 0 && !refs.error && <div className="muted small">No images found.</div>}
      <div className="ref-grid">
        {refs.images.map((img) => (
          <button
            key={img.id}
            className={`ref ${state.pickedReferenceId === img.id ? "selected" : ""}`}
            onClick={() => dispatch({ type: "pickReference", id: state.pickedReferenceId === img.id ? undefined : img.id })}
            title={`${img.title}${img.credit ? ` — ${img.credit}` : ""}`}
          >
            <img src={img.thumbUrl} alt={img.title} loading="lazy" referrerPolicy="no-referrer" />
          </button>
        ))}
      </div>
      <div ref={sentinel} className="muted small center">
        {refs.loading ? "Loading…" : refs.nextOffset == null ? (refs.images.length ? "End of results" : "") : ""}
      </div>
    </div>
  );
}

/** Process 6: [human specify] refinement_instruction → [model_6 modify] → … */
function RefineTab({ idea }: { idea: Idea }) {
  const { dispatch } = useApp();
  const scoresFor = useCreativeScores();
  const [text, setText] = useState("");
  function run() {
    const refinementInstruction = text.trim();
    if (!refinementInstruction) return;
    const creativeScores = scoresFor(COUNTS.refine);
    void runPipeline(dispatch, {
      kind: "refine",
      input: { parentIdeaId: idea.id, refinementInstruction, creativeScores },
      describe: () => api.refine({ ideaDescription: idea.description, refinementInstruction, creativeScores }).then((r) => r.descriptions),
    });
    setText("");
  }
  return (
    <div className="tab-body">
      <textarea rows={3} placeholder="e.g. make it night time with bioluminescent plants, and lower the camera" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.metaKey || e.ctrlKey) && run()} />
      <CreativityControl n={COUNTS.refine} compact />
      <button className="primary" disabled={!text.trim()} onClick={run}>
        Refine ({COUNTS.refine} variations)
      </button>
      <div className="muted small">Pick a variation in the overview to keep refining it.</div>
    </div>
  );
}

/** Process 7: [human specify] next_scene_instruction → [model_2 generate] → … (no re-captioning). */
function NextSceneTab({ idea }: { idea: Idea }) {
  const { dispatch } = useApp();
  const scoresFor = useCreativeScores();
  const [text, setText] = useState("");
  function run() {
    const nextSceneInstruction = text.trim();
    if (!nextSceneInstruction) return;
    const creativeScores = scoresFor(COUNTS.nextScene);
    void runPipeline(dispatch, {
      kind: "next-scene",
      input: { parentIdeaId: idea.id, nextSceneInstruction, creativeScores },
      describe: () =>
        api.brainstorm({ designInstruction: nextSceneInstruction, baseDescription: idea.description, creativeScores }).then((r) => r.descriptions),
    });
    setText("");
  }
  return (
    <div className="tab-body">
      <textarea rows={3} placeholder="e.g. the interior of the main hall in this world" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.metaKey || e.ctrlKey) && run()} />
      <CreativityControl n={COUNTS.nextScene} compact />
      <button className="primary" disabled={!text.trim()} onClick={run}>
        Generate related scenes ({COUNTS.nextScene})
      </button>
    </div>
  );
}
