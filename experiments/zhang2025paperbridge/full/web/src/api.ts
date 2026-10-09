// Thin client for the backend steps. Function names follow design.json operations.
import type {
  Framework, LockedFields, Paper, PaperGroup, PaperTopics, Perspective, RationaleStrategy, ScoredPerspective, Slide,
} from "../../shared/types.ts";

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error ?? res.statusText);
  }
  return res.json();
}

/** process 1 · tool_1 execute */
export const fetchPapers = (scholarUrl: string) => post<{ papers: Paper[] }>("/api/papers/fetch", { scholarUrl }).then((r) => r.papers);
/** process 1 · model_1 assign */
export const assignTopics = (papers: Paper[], intent: string) =>
  post<{ topics: PaperTopics }>("/api/papers/topics", { papers, intent }).then((r) => r.topics);

export interface ExploreResult {
  sparks: ScoredPerspective[];
  candidateCount: number;
  embedding: { method: string; axes: string[] };
}
/** process 2 · model_1 generate~ → model_2 translate → tool_2 evaluate → tool_2 select (streamed stages) */
export async function exploreTopDown(
  selectedPapers: Paper[], intent: string, framework: Framework, onStage: (stage: string, message: string) => void,
): Promise<ExploreResult> {
  const res = await fetch("/api/topdown/explore", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ selectedPapers, intent, framework }),
  });
  if (!res.ok || !res.body) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error ?? res.statusText);
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const msg = JSON.parse(buf.slice(0, nl));
      buf = buf.slice(nl + 1);
      if (msg.stage === "error") throw new Error(msg.message);
      if (msg.stage === "done") return msg as ExploreResult;
      onStage(msg.stage, msg.message);
    }
  }
  throw new Error("Exploration ended without a result");
}

/** processes 3 & 5 · model_1 modify~ */
export const regenerateUnlocked = (perspective: Perspective, locked: LockedFields) =>
  post<{ perspective: Perspective }>("/api/perspective/regenerate", { perspective, locked }).then((r) => r.perspective);
/** process 4 · model_1 generate~ */
export const generateBottomUp = (selectedPapers: Paper[], intent: string, framework: Framework, grouping: PaperGroup[]) =>
  post<{ perspective: Perspective }>("/api/bottomup/generate", { selectedPapers, intent, framework, grouping }).then((r) => r.perspective);
/** processes 6 & 7 · model_3 generate~ */
export const generateIllustration = (perspective: Perspective) =>
  post<{ svg: string }>("/api/illustration", { perspective }).then((r) => r.svg);
/** processes 6 & 7 · tool_3 compose */
export const composePerspectiveSlide = (perspective: Perspective, illustrationSvg?: string) =>
  post<{ slide: Slide }>("/api/slides/perspective", { perspective, illustrationSvg }).then((r) => r.slide);
/** process 8 · model_1 generate~ */
export const generateRationale = (perspective: Perspective, strategy: RationaleStrategy) =>
  post<{ title: string; narration: string }>("/api/rationale", { perspective, strategy });
/** process 8 · tool_3 compose */
export const composeRationaleSlide = (title: string, narration: string) =>
  post<{ slide: Slide }>("/api/slides/rationale", { title, narration }).then((r) => r.slide);
/** process 9 · tool_3 compose */
export async function exportDeck(slides: Slide[]): Promise<Blob> {
  const res = await fetch("/api/export", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ slides }) });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? res.statusText);
  return res.blob();
}
