// tool_6: the session store. Deterministic compose (append to r9) and match (retrieval).
import path from "node:path";
import { SESSIONS_DIR, newId, readJson, safeId, writeJson } from "../store.ts";
import type {
  AnswerVersion,
  DialogueEntry,
  Evaluation,
  IndexSegment,
  MatchedContext,
  ProgressEntry,
  QuestionType,
  RefinementType,
  Session,
  VideoIndex,
} from "../types.ts";

const file = (id: string) => path.join(SESSIONS_DIR, `${safeId(id)}.json`);

export async function createSession(videoId: string): Promise<Session> {
  const s: Session = { id: newId(), videoId, createdAt: new Date().toISOString(), version: 1, currentSegment: null, progress: [], dialogue: [] };
  await writeJson(file(s.id), s);
  return s;
}

export async function loadSession(id: string): Promise<Session> {
  const s = await readJson<Session>(file(id));
  if (!s) throw new Error(`session ${id} not found`);
  return s;
}

async function save(s: Session): Promise<Session> {
  s.version += 1;
  await writeJson(file(s.id), s);
  return s;
}

// ---------- compose ----------

/** P2 [tool_6 compose]: r9_1 + r10 + r11 → r9_2. Feedback (r12) is attached after generation. */
export async function recordProgress(s: Session, entry: Omit<ProgressEntry, "feedback">): Promise<Session> {
  s.progress.push({ ...entry, feedback: "" });
  if (entry.evaluation.segmentIndex >= 0) s.currentSegment = entry.evaluation.segmentIndex;
  return save(s);
}

export async function attachFeedback(s: Session, feedback: string): Promise<Session> {
  const last = s.progress.at(-1);
  if (last) last.feedback = feedback;
  await writeJson(file(s.id), s);
  return s;
}

/** P3 [tool_6 compose]: r19_1 (+ question context) → r9_3. */
export async function recordAnswer(
  s: Session,
  d: { kind: DialogueEntry["kind"]; question: string; questionType?: QuestionType; prompt?: string; answer: string },
): Promise<{ session: Session; entry: DialogueEntry }> {
  const entry: DialogueEntry = {
    id: newId(),
    at: new Date().toISOString(),
    kind: d.kind,
    question: d.question,
    questionType: d.questionType,
    prompt: d.prompt,
    versions: [{ at: new Date().toISOString(), text: d.answer }],
  };
  s.dialogue.push(entry);
  return { session: await save(s), entry };
}

/** P4 [tool_6 compose]: logs r19_2 as a new version of the answer; earlier versions are kept. */
export async function recordRefinement(s: Session, entryId: string, v: AnswerVersion): Promise<{ session: Session; entry: DialogueEntry }> {
  const entry = s.dialogue.find((d) => d.id === entryId);
  if (!entry) throw new Error("answer not found");
  entry.versions.push(v);
  await writeJson(file(s.id), s); // the design keeps r9_3 at the same version here
  return { session: s, entry };
}

// ---------- match ----------

const STOP = new Set(
  "a an the and or but if then so to of in on at for with by from is are was were be been do does did i me my you your it its this that these those what when where how why which who can could should would will shall may might there here up down out about into over again just now please show tell next step".split(
    " ",
  ),
);
export const tokens = (t: string) =>
  t
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOP.has(w))
    .map((w) => w.replace(/(ing|ed|es|s)$/, ""));

function score(query: string[], text: string): number {
  const bag = new Set(tokens(text));
  return query.reduce((n, w) => n + (bag.has(w) ? 1 : 0), 0);
}

function summarizeProgress(s: Session, index: VideoIndex): string {
  if (!s.progress.length) return "No progress check-ins yet.";
  const last = s.progress.at(-1)!;
  const seg = index.segments[last.evaluation.segmentIndex];
  return `${s.progress.length} check-in(s). Latest: status ${last.evaluation.status}${seg ? ` at segment ${seg.index} (${seg.start.toFixed(0)}s)` : ""}.`;
}

/** P3 [tool_6 match]: r15 + r16 (+ r7, r10, r9_2) → r17. */
export function matchContext(r15: string, r16: QuestionType, r7: VideoIndex, s: Session, r10: string | null): MatchedContext {
  const q = tokens(r15);
  const cur = s.currentSegment != null ? r7.segments[s.currentSegment] ?? null : null;
  const ranked = r7.segments
    .map((seg) => ({ seg, sc: score(q, `${seg.speech} ${seg.visual} ${seg.subtitles}`) }))
    .filter((x) => x.sc > 0)
    .sort((a, b) => b.sc - a.sc)
    .map((x) => x.seg);
  let segments: IndexSegment[] = ranked.slice(0, 3);
  if (r16 === "next_step" && cur) segments = r7.segments.slice(cur.index + 1, cur.index + 3);
  if (r16 === "next_step" && !cur) segments = r7.segments.slice(0, 2);
  if (!segments.length && r16 !== "my_progress") segments = r7.segments.slice(0, Math.min(3, r7.segments.length));
  const last = s.progress.at(-1);
  const wantsScene = r16 === "visual_detail" || r16 === "my_progress" || r16 === "next_step";
  return {
    questionType: r16,
    segments: segments.sort((a, b) => a.index - b.index),
    currentSegment: cur,
    latestScene: wantsScene && last ? { description: r10 ?? last.sceneDescription, evaluation: last.evaluation, at: last.at } : null,
    progressSummary: summarizeProgress(s, r7),
  };
}

export interface HistoryMatch {
  query: string;
  entries: { at: string; kind: "check-in" | "question" | "history"; text: string }[];
}

/** P5 [tool_6 match]: r26 + r9_3 → r27 (session-log entries relevant to the history question). */
export function matchHistory(r26: string, s: Session): HistoryMatch {
  const q = tokens(r26);
  const all: (HistoryMatch["entries"][number] & { sc: number; order: number })[] = [];
  let order = 0;
  for (const p of s.progress)
    all.push({
      at: p.at,
      kind: "check-in",
      text: `Snapshot: ${p.sceneDescription} Judgement: ${p.evaluation.status}, ${p.evaluation.matches}. Feedback given: ${p.feedback}`,
      sc: 0,
      order: order++,
    });
  for (const d of s.dialogue)
    all.push({ at: d.at, kind: d.kind, text: `Asked: "${d.question}". Answered: "${d.versions.at(-1)!.text}"`, sc: 0, order: order++ });
  all.sort((a, b) => a.at.localeCompare(b.at));
  all.forEach((e, i) => (e.sc = score(q, e.text) + i / (all.length * 10 || 1))); // ties broken by recency
  const top = [...all].sort((a, b) => b.sc - a.sc).slice(0, 6);
  top.sort((a, b) => a.at.localeCompare(b.at));
  return { query: r26, entries: top.map(({ at, kind, text }) => ({ at, kind, text })) };
}

export type { Evaluation, RefinementType };
