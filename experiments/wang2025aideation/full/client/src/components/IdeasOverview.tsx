// Ideas overview: every generated collection as a round. Clicking a card is [human select]
// (process 3, and the closing select of the process 5 / 6 loops).
import { useApp } from "../App.tsx";
import { paintIdea } from "../pipeline.ts";
import type { Idea, Round } from "../state.ts";
import { ScoreBadge } from "./CreativityControl.tsx";

const KIND_LABEL: Record<Round["kind"], string> = {
  brainstorm: "Brainstorm",
  "image-brainstorm": "Brainstorm with image",
  combine: "Combine reference",
  refine: "Refine by instruction",
  "next-scene": "Related scene",
};

const STEP_LABEL: Record<Round["step"], string> = {
  captioning: "Captioning image…",
  describing: "Writing concept descriptions…",
  extracting: "Extracting keywords…",
  painting: "Generating images…",
  done: "",
  error: "Failed",
};

export function IdeasOverview() {
  const { state } = useApp();
  if (state.rounds.length === 0) {
    return (
      <main className="overview empty">
        <div>
          <h2>No ideas yet</h2>
          <p className="muted">Write a design specification on the left and press Brainstorm.</p>
        </div>
      </main>
    );
  }
  return (
    <main className="overview">
      {state.rounds.map((r) => (
        <RoundView key={r.id} round={r} />
      ))}
    </main>
  );
}

function RoundView({ round }: { round: Round }) {
  const { state, dispatch } = useApp();
  const parent = round.input.parentIdeaId ? state.ideas[round.input.parentIdeaId] : undefined;
  const ideas = round.ideaIds.map((id) => state.ideas[id]).filter(Boolean);
  const placeholders = ideas.length === 0 && round.step !== "error" ? round.input.creativeScores.length : 0;
  const working = !["done", "error"].includes(round.step);
  return (
    <section className={`round kind-${round.kind}`}>
      <header className="round-head">
        <span className="kind-badge">{KIND_LABEL[round.kind]}</span>
        <span className="round-summary">{summary(round)}</span>
        {parent && (
          <button className="link small" onClick={() => dispatch({ type: "selectIdea", id: parent.id })}>
            from “{parent.title}”
          </button>
        )}
        <span className={`step ${round.step === "error" ? "error" : "muted"}`}>
          {working && <span className="spinner" />} {STEP_LABEL[round.step]} {round.error && `— ${round.error}`}
        </span>
        <button className="ghost small" title="Remove this round" onClick={() => dispatch({ type: "deleteRound", id: round.id })}>
          ×
        </button>
      </header>
      {(round.input.imageCaption || round.input.referenceCaption) && (
        <div className="round-caption small">
          {round.input.inputImageUrl && <img src={round.input.inputImageUrl} alt="" />}
          {round.input.referenceImage && <img src={round.input.referenceImage.thumbUrl} alt="" />}
          <span>
            <b>Caption:</b> {round.input.imageCaption ?? round.input.referenceCaption}
          </span>
        </div>
      )}
      <div className="grid">
        {ideas.map((idea) => (
          <IdeaCard key={idea.id} idea={idea} selected={state.selectedIdeaId === idea.id} onRegenerate={() => paintIdea(dispatch, idea.id, idea.description, idea.keywords)} />
        ))}
        {Array.from({ length: placeholders }, (_, i) => (
          <div key={i} className="card skeleton">
            <div className="thumb shimmer" />
            <div className="card-body">
              <div className="line shimmer" />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function summary(r: Round): string {
  const i = r.input;
  switch (r.kind) {
    case "brainstorm":
    case "image-brainstorm":
      return `“${i.designInstruction}”`;
    case "combine":
      return `keyword “${i.searchKeyword}” + reference “${i.referenceImage?.title ?? ""}”`;
    case "refine":
      return `“${i.refinementInstruction}”`;
    case "next-scene":
      return `“${i.nextSceneInstruction}”`;
  }
}

function IdeaCard({ idea, selected, onRegenerate }: { idea: Idea; selected: boolean; onRegenerate: () => void }) {
  const { dispatch } = useApp();
  return (
    <div className={`card ${selected ? "selected" : ""}`} onClick={() => dispatch({ type: "selectIdea", id: idea.id })} title={idea.description}>
      <div className="thumb">
        {idea.imageStatus === "done" && idea.imageUrl && <img src={idea.imageUrl} alt={idea.title} />}
        {idea.imageStatus === "pending" && <div className="shimmer fill" />}
        {idea.imageStatus === "error" && (
          <div className="thumb-error">
            <span className="small">Image failed</span>
            <button
              className="ghost small"
              onClick={(e) => {
                e.stopPropagation();
                onRegenerate();
              }}
            >
              Retry
            </button>
          </div>
        )}
      </div>
      <div className="card-body">
        <div className="card-title">{idea.title}</div>
        <ScoreBadge score={idea.creativeScore} />
      </div>
    </div>
  );
}
