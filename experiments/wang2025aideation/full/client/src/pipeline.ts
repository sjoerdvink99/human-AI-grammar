// Orchestrates each process: [model_1 translate]? → [model_2|5|6 …] → [model_3 extract] → [model_4 generate].
// Results are dispatched step by step so the overview fills in progressively.
import type { Dispatch } from "react";
import type { Keywords, ScoredDescription } from "../../shared/types.ts";
import { api } from "./api.ts";
import type { Action, Idea, Round, RoundKind } from "./state.ts";
import { uid } from "./state.ts";

export interface PipelineSpec {
  kind: RoundKind;
  input: Round["input"];
  /** Optional captioning step (model_1 translate); returns the caption to store on the round. */
  caption?: () => Promise<{ field: "imageCaption" | "referenceCaption"; caption: string }>;
  /** The description-producing model step (model_2 generate / model_5 modify / model_6 modify). */
  describe: (caption?: string) => Promise<ScoredDescription[]>;
}

export async function runPipeline(dispatch: Dispatch<Action>, spec: PipelineSpec): Promise<void> {
  const roundId = uid();
  dispatch({
    type: "addRound",
    round: { id: roundId, kind: spec.kind, createdAt: Date.now(), step: spec.caption ? "captioning" : "describing", ideaIds: [], input: spec.input },
  });
  const fail = (e: unknown) => dispatch({ type: "updateRound", id: roundId, patch: { step: "error", error: (e as Error).message } });

  let caption: string | undefined;
  try {
    if (spec.caption) {
      const c = await spec.caption();
      caption = c.caption;
      dispatch({ type: "setRoundInput", id: roundId, patch: { [c.field]: c.caption } });
      dispatch({ type: "updateRound", id: roundId, patch: { step: "describing" } });
    }
  } catch (e) {
    return fail(e);
  }

  let ideas: Idea[];
  try {
    const descriptions = await spec.describe(caption);
    ideas = descriptions.map((d) => ({
      id: uid(),
      roundId,
      title: d.title,
      description: d.description,
      creativeScore: d.creativeScore,
      keywordsStatus: "pending",
      imageStatus: "pending",
    }));
    dispatch({ type: "addIdeas", roundId, ideas });
    dispatch({ type: "updateRound", id: roundId, patch: { step: "extracting" } });
  } catch (e) {
    return fail(e);
  }

  // [model_3 extract]
  let keywords: (Keywords | undefined)[] = ideas.map(() => undefined);
  try {
    keywords = (await api.keywords(ideas.map((i) => i.description))).keywords;
    ideas.forEach((idea, i) => dispatch({ type: "updateIdea", id: idea.id, patch: { keywords: keywords[i], keywordsStatus: "done" } }));
  } catch {
    ideas.forEach((idea) => dispatch({ type: "updateIdea", id: idea.id, patch: { keywordsStatus: "error" } }));
  }

  // [model_4 generate] — all images in parallel (server limits concurrency)
  dispatch({ type: "updateRound", id: roundId, patch: { step: "painting" } });
  await Promise.all(ideas.map((idea, i) => paintIdea(dispatch, idea.id, idea.description, keywords[i])));
  dispatch({ type: "updateRound", id: roundId, patch: { step: "done" } });
}

/** [model_4 generate] for one idea; also used by the per-image "Regenerate" control. */
export async function paintIdea(dispatch: Dispatch<Action>, ideaId: string, description: string, keywords?: Keywords) {
  dispatch({ type: "updateIdea", id: ideaId, patch: { imageStatus: "pending", imageError: undefined } });
  try {
    const { imageUrl } = await api.image(description, keywords);
    dispatch({ type: "updateIdea", id: ideaId, patch: { imageUrl, imageStatus: "done" } });
  } catch (e) {
    dispatch({ type: "updateIdea", id: ideaId, patch: { imageStatus: "error", imageError: (e as Error).message } });
  }
}

/** Re-run [model_3 extract] for a single idea whose keywords failed. */
export async function reextract(dispatch: Dispatch<Action>, idea: Idea) {
  dispatch({ type: "updateIdea", id: idea.id, patch: { keywordsStatus: "pending" } });
  try {
    const { keywords } = await api.keywords([idea.description]);
    dispatch({ type: "updateIdea", id: idea.id, patch: { keywords: keywords[0], keywordsStatus: "done" } });
  } catch {
    dispatch({ type: "updateIdea", id: idea.id, patch: { keywordsStatus: "error" } });
  }
}
