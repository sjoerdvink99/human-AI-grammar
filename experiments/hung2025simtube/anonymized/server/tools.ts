// Deterministic tool steps (tool_1, tool_2, tool_3) and input parsing.
import type { Comment, Frame, GraphNode, Metadata, QAGraph, QuestionItem, Segment, Transcript, TranscriptSegment } from '../shared/types.ts';

// ---------- input parsing ----------

/** r4: accepts a JSON array (strings or {text, author, likes}) or one comment per line. */
export function parseComments(raw: string): Comment[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  let items: { text: string; author?: string; likes?: number }[] = [];
  if (trimmed.startsWith('[')) {
    const arr = JSON.parse(trimmed) as unknown[];
    items = arr.map((x) =>
      typeof x === 'string'
        ? { text: x }
        : {
            text: String((x as Record<string, unknown>).text ?? (x as Record<string, unknown>).comment ?? ''),
            author: (x as Record<string, unknown>).author as string | undefined,
            likes: Number((x as Record<string, unknown>).likes ?? 0),
          },
    );
  } else {
    items = trimmed.split(/\r?\n/).map((line) => ({ text: line }));
  }
  return items
    .map((c) => ({ ...c, text: c.text.trim() }))
    .filter((c) => c.text.length > 0)
    .map((c, i) => ({ id: `c${i + 1}`, author: c.author || 'viewer', text: c.text.slice(0, 2000), likes: Number.isFinite(c.likes) ? c.likes! : 0 }));
}

function parseTime(t: string): number {
  const parts = t.replace(',', '.').split(':').map(Number);
  return parts.reduce((acc, p) => acc * 60 + p, 0);
}

/** Alternative source for r7: an .srt or .vtt subtitle file. */
export function parseSubtitles(text: string): TranscriptSegment[] {
  const out: TranscriptSegment[] = [];
  const blocks = text.replace(/\r/g, '').split(/\n\n+/);
  for (const block of blocks) {
    const lines = block.split('\n');
    const idx = lines.findIndex((l) => l.includes('-->'));
    if (idx < 0) continue;
    const [a, b] = lines[idx].split('-->').map((s) => s.trim().split(' ')[0]);
    const body = lines
      .slice(idx + 1)
      .join(' ')
      .replace(/<[^>]+>/g, '')
      .trim();
    if (body) out.push({ start: parseTime(a), end: parseTime(b), text: body });
  }
  return out;
}

// ---------- tool_1 compose: r5 + r7 → r8 ----------

export function composeSegments(frames: Frame[], transcript: Transcript, duration: number): Segment[] {
  const sorted = [...frames].sort((a, b) => a.time - b.time);
  return sorted.map((frame, i) => {
    const start = i === 0 ? 0 : (sorted[i - 1].time + frame.time) / 2;
    const end = i === sorted.length - 1 ? duration : (frame.time + sorted[i + 1].time) / 2;
    const speech = transcript.segments
      .filter((s) => {
        const mid = (s.start + s.end) / 2;
        return mid >= start && mid < end;
      })
      .map((s) => s.text)
      .join(' ');
    return { index: i, start, end, frame, speech };
  });
}

// ---------- tool_2 match / select: r12 + r13 → r14 → r15 ----------

export function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na === 0 || nb === 0 ? 0 : dot / Math.sqrt(na * nb);
}

export function matchComments(summaryVector: number[], commentVectors: Record<string, number[]>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [id, v] of Object.entries(commentVectors)) out[id] = Math.round(cosine(summaryVector, v) * 1000) / 1000;
  return out;
}

export const RELEVANCE_THRESHOLD = 0.3;
export const MAX_RELEVANT_COMMENTS = 40;

export function selectComments(relevance: Record<string, number>, threshold = RELEVANCE_THRESHOLD, max = MAX_RELEVANT_COMMENTS): string[] {
  return Object.entries(relevance)
    .filter(([, s]) => s >= threshold)
    .sort((a, b) => b[1] - a[1])
    .slice(0, max)
    .map(([id]) => id);
}

// ---------- tool_3 select: r16 + r11 + r15 → r17 + r18 ----------

const STOP = new Set(
  'a an the and or but of to in on for with is are was were be been it this that these those what why how when where who which do does did can could would should i you he she we they my your his her our their at by from as about into than then so if not no yes just more most very there here video'.split(
    ' ',
  ),
);

export function tokens(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9À-ɏ]+/g) ?? []).filter((t) => t.length > 2 && !STOP.has(t)).map((t) => t.replace(/(ies|es|s)$/, ''));
}

/** TF-IDF weighted overlap between a query and each document. */
export function lexicalScores(query: string, docs: string[]): number[] {
  const docTokens = docs.map((d) => new Set(tokens(d)));
  const df = new Map<string, number>();
  for (const set of docTokens) for (const t of set) df.set(t, (df.get(t) ?? 0) + 1);
  const q = new Set(tokens(query));
  return docTokens.map((set) => {
    let s = 0;
    for (const t of q) if (set.has(t)) s += Math.log(1 + docs.length / (df.get(t) ?? 1));
    return s;
  });
}

function topK(scores: number[], k: number): number[] {
  return scores
    .map((s, i) => [s, i] as const)
    .filter(([s]) => s > 0)
    .sort((a, b) => b[0] - a[0])
    .slice(0, k)
    .map(([, i]) => i);
}

export function selectEvidence(
  questions: { question: string; sourceCommentIds?: string[] }[],
  topics: string[],
  relevantComments: Comment[],
): { topics: string[]; commentIds: string[] }[] {
  return questions.map((q) => {
    const topicIdx = topK(lexicalScores(q.question, topics), 2);
    const commentScores = lexicalScores(q.question, relevantComments.map((c) => c.text));
    // comments the question was derived from get a boost
    relevantComments.forEach((c, i) => {
      if (q.sourceCommentIds?.includes(c.id)) commentScores[i] += 5;
    });
    const commentIdx = topK(commentScores, 3);
    return {
      topics: (topicIdx.length ? topicIdx : [0]).map((i) => topics[i]).filter(Boolean),
      commentIds: commentIdx.map((i) => relevantComments[i].id),
    };
  });
}

// ---------- tool_3 compose: r16 + r19 + r10 → r20 ----------

/** Extract [mm:ss] / [h:mm:ss] references from an answer. */
export function extractTimes(text: string): number[] {
  const out = new Set<number>();
  for (const m of text.matchAll(/\[(\d{1,2}:)?(\d{1,2}):(\d{2})\]/g)) {
    out.add((m[1] ? Number(m[1].slice(0, -1)) * 3600 : 0) + Number(m[2]) * 60 + Number(m[3]));
  }
  return [...out].sort((a, b) => a - b);
}

let counter = 0;
const nid = (p: string) => `${p}${Date.now().toString(36)}${(counter++).toString(36)}`;

export function composeGraph(metadata: Metadata, summary: string, topics: string[], questions: QuestionItem[]): QAGraph {
  const now = new Date().toISOString();
  const root: GraphNode = {
    id: 'root',
    parentId: null,
    kind: 'video',
    label: metadata.title || 'Untitled video',
    body: summary,
    times: extractTimes(summary),
    topics,
    commentIds: [],
    origin: 'pipeline',
    createdAt: now,
  };
  const nodes: GraphNode[] = [root];
  for (const q of questions) {
    nodes.push({
      id: q.id,
      parentId: 'root',
      kind: 'question',
      label: q.question,
      body: q.answer ?? '',
      times: extractTimes(q.answer ?? ''),
      topics: q.topics,
      commentIds: q.commentIds,
      origin: 'pipeline',
      createdAt: now,
    });
  }
  return { version: 1, nodes };
}

/** Process 2 compose: attach r23 under the selected node r21 (loop back to r20). */
export function addChild(graph: QAGraph, parentId: string, question: string, answer: string): QAGraph {
  if (!graph.nodes.some((n) => n.id === parentId)) throw new Error(`unknown node ${parentId}`);
  const node: GraphNode = {
    id: nid('f'),
    parentId,
    kind: 'followup',
    label: question,
    body: answer,
    times: extractTimes(answer),
    topics: [],
    commentIds: [],
    origin: 'followup',
    createdAt: new Date().toISOString(),
  };
  return { version: graph.version + 1, nodes: [...graph.nodes, node] };
}

/** Process 3 compose: r20_1 + r25 → r20_2, a new question branch under the root. */
export function addRoot(graph: QAGraph, question: string, answer: string): QAGraph {
  const node: GraphNode = {
    id: nid('q'),
    parentId: 'root',
    kind: 'question',
    label: question,
    body: answer,
    times: extractTimes(answer),
    topics: [],
    commentIds: [],
    origin: 'ask',
    createdAt: new Date().toISOString(),
  };
  return { version: graph.version + 1, nodes: [...graph.nodes, node] };
}

export function fmtTime(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** Serialize the graph as an indented outline for prompts. */
export function graphOutline(graph: QAGraph, maxBody = 300): string {
  const children = new Map<string | null, GraphNode[]>();
  for (const n of graph.nodes) children.set(n.parentId, [...(children.get(n.parentId) ?? []), n]);
  const lines: string[] = [];
  const walk = (n: GraphNode, depth: number) => {
    lines.push(`${'  '.repeat(depth)}- [${n.id}] ${n.label}: ${n.body.slice(0, maxBody).replace(/\s+/g, ' ')}`);
    for (const c of children.get(n.id) ?? []) walk(c, depth + 1);
  };
  for (const r of children.get(null) ?? []) walk(r, 0);
  return lines.join('\n');
}
