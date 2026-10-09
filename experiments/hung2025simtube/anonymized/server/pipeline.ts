// Process 1: video + metadata + thumbnail + comments → question map (r20).
import fs from 'node:fs';
import path from 'node:path';
import type { Comment, Project, QuestionItem, Segment, StageKey, Transcript } from '../shared/types.ts';
import { callModel, transcribe } from './model.ts';
import { projectDir, saveProject, urlToPath } from './store.ts';
import { composeGraph, composeSegments, fmtTime, matchComments, parseSubtitles, selectComments, selectEvidence } from './tools.ts';

// ---------- validation helpers ----------
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
function str(v: unknown, field: string, min = 1): string {
  if (typeof v !== 'string' || v.trim().length < min) throw new Error(`${field} must be a non-empty string`);
  return v.trim();
}
function arr(v: unknown, field: string): unknown[] {
  if (!Array.isArray(v)) throw new Error(`${field} must be an array`);
  return v;
}
const clamp01 = (x: unknown) => {
  const n = Number(x);
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0;
};

const metaBlock = (p: Project) =>
  `VIDEO METADATA\ntitle: ${p.metadata.title}\nchannel: ${p.metadata.channel}\npublished: ${p.metadata.publishedAt}\nurl: ${p.metadata.url}\ndescription: ${p.metadata.description.slice(0, 1500)}\nduration: ${fmtTime(p.duration)}`;

async function mapLimit<T, R>(items: T[], limit: number, fn: (x: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i], i);
      }
    }),
  );
  return out;
}

// ---------- model_1 translate: r6 → r7 ----------
async function stageTranscribe(p: Project): Promise<Transcript> {
  const subs = path.join(projectDir(p.id), 'subtitles.txt');
  if (fs.existsSync(subs)) {
    return { source: 'subtitles', language: 'auto', segments: parseSubtitles(fs.readFileSync(subs, 'utf8')) };
  }
  if (!p.audioFile) return { source: 'none', language: 'none', segments: [] };
  const buf = fs.readFileSync(urlToPath(p.audioFile));
  const pcm = new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.byteLength / 4));
  const { language, segments } = await transcribe(pcm);
  return { source: 'whisper', language, segments };
}

// ---------- model_2 generate~: r8 → r9 ----------
async function describeSegments(p: Project, segments: Segment[]): Promise<Segment[]> {
  const BATCH = 4;
  const batches: Segment[][] = [];
  for (let i = 0; i < segments.length; i += BATCH) batches.push(segments.slice(i, i + BATCH));
  const dir = projectDir(p.id);
  const results = await mapLimit(batches, 3, (batch) =>
    callModel<{ index: number; description: string }[]>({
      role: 'model_2',
      system:
        'You are a video analyst. For each video segment you get one keyframe image and the speech spoken during that segment. ' +
        'Write a factual description (2-3 sentences) of what is shown and said in the segment. Do not speculate beyond the frame and speech.',
      images: batch.map((s) => urlToPath(s.frame.file)),
      imageDir: dir,
      prompt:
        `${metaBlock(p)}\n\nSEGMENTS\n` +
        batch
          .map((s) => `segment ${s.index} [${fmtTime(s.start)}–${fmtTime(s.end)}] keyframe: ${urlToPath(s.frame.file)}\nspeech: ${s.speech || '(no speech)'}`)
          .join('\n\n') +
        `\n\nReturn a JSON array: [{"index": <segment index>, "description": "<description>"}] with one entry per segment above.`,
      validate: (v) => {
        const items = arr(v, 'reply').map((x) => {
          if (!isObj(x)) throw new Error('items must be objects');
          return { index: Number(x.index), description: str(x.description, 'description') };
        });
        for (const s of batch) if (!items.some((it) => it.index === s.index)) throw new Error(`missing segment ${s.index}`);
        return items;
      },
    }),
  );
  const byIndex = new Map(results.flat().map((r) => [r.index, r.description]));
  return segments.map((s) => ({ ...s, description: byIndex.get(s.index) }));
}

// ---------- model_3 generate~: r9 + r7 + r2 → r10 + r11 ----------
async function summarize(p: Project, segments: Segment[], transcript: Transcript) {
  const transcriptText = transcript.segments
    .map((s) => `[${fmtTime(s.start)}] ${s.text}`)
    .join('\n')
    .slice(0, 20000);
  return callModel<{ summary: string; topics: string[] }>({
    role: 'model_3',
    system:
      'You summarize videos. Using the metadata, the timestamped transcript and the per-segment descriptions, write ' +
      '(1) a summary of the whole video in 4-7 sentences that cites moments as [m:ss], and ' +
      '(2) 4-8 key topics in the order they appear, each written as "Topic name (m:ss–m:ss): one-sentence description".',
    prompt:
      `${metaBlock(p)}\n\nTRANSCRIPT\n${transcriptText || '(no speech)'}\n\nSEGMENT DESCRIPTIONS\n` +
      segments.map((s) => `[${fmtTime(s.start)}–${fmtTime(s.end)}] ${s.description}`).join('\n') +
      `\n\nReturn JSON: {"summary": "<summary>", "topics": ["<topic>", ...]}`,
    validate: (v) => {
      if (!isObj(v)) throw new Error('reply must be an object');
      const topics = arr(v.topics, 'topics').map((t, i) => str(t, `topics[${i}]`));
      if (topics.length < 2 || topics.length > 10) throw new Error('expected 4-8 topics');
      return { summary: str(v.summary, 'summary', 40), topics };
    },
  });
}

// ---------- model_4 translate: r10 + r4 (on axes r11) → r12 + r13 ----------
const MAX_COMMENTS = 300;
async function embed(p: Project, summary: string, topics: string[], comments: Comment[]) {
  const dims = topics.length;
  const BATCH = 50;
  const batches: Comment[][] = [];
  for (let i = 0; i < comments.length; i += BATCH) batches.push(comments.slice(i, i + BATCH));
  if (batches.length === 0) batches.push([]);
  const axes = topics.map((t, i) => `axis ${i}: ${t}`).join('\n');
  const system =
    'You map texts into a fixed numeric topic space. For each text output a vector with one number per axis, ' +
    'between 0 and 1, saying how strongly the text is about that axis (0 = unrelated). Texts unrelated to every axis get all zeros. ' +
    'Be calibrated and consistent across texts.';
  const results = await mapLimit(batches, 3, (batch, bi) =>
    callModel<{ summary?: number[]; comments: Record<string, number[]> }>({
      role: 'model_4',
      system,
      prompt:
        `AXES (${dims})\n${axes}\n\n` +
        (bi === 0 ? `TEXT "summary":\n${summary}\n\n` : '') +
        `COMMENTS\n${batch.map((c) => `${c.id}: ${c.text.slice(0, 500).replace(/\s+/g, ' ')}`).join('\n')}\n\n` +
        `Return JSON: {${bi === 0 ? '"summary": [<${dims} numbers>], ' : ''}"comments": {"<comment id>": [<${dims} numbers>], ...}} with an entry for every comment id.`,
      validate: (v) => {
        if (!isObj(v) || !isObj(v.comments)) throw new Error('reply must be {comments:{...}}');
        const vec = (x: unknown, f: string) => {
          const a = arr(x, f);
          if (a.length !== dims) throw new Error(`${f} must have ${dims} numbers`);
          return a.map(clamp01);
        };
        const out: { summary?: number[]; comments: Record<string, number[]> } = { comments: {} };
        if (bi === 0) out.summary = vec(v.summary, 'summary');
        for (const c of batch) out.comments[c.id] = vec((v.comments as Record<string, unknown>)[c.id], `comments.${c.id}`);
        return out;
      },
    }),
  );
  return {
    summaryVector: results[0].summary!,
    commentVectors: Object.assign({}, ...results.map((r) => r.comments)) as Record<string, number[]>,
  };
}

// ---------- model_5 generate~: r15 + r10 + r11 → r16 ----------
async function generateQuestions(p: Project, summary: string, topics: string[], relevant: Comment[]) {
  return callModel<{ question: string; sourceCommentIds: string[] }[]>({
    role: 'model_5',
    system:
      'You help viewers understand a video. From the viewer comments, identify the questions viewers raise or would want answered: ' +
      'points of confusion, curiosity, requests for clarification, and disagreements. Merge duplicates. Each question must be answerable ' +
      'from the video content. Write each as a short, self-contained question.',
    prompt:
      `${metaBlock(p)}\n\nSUMMARY\n${summary}\n\nTOPICS\n${topics.map((t) => `- ${t}`).join('\n')}\n\nRELEVANT COMMENTS\n` +
      (relevant.length ? relevant.map((c) => `${c.id} (${c.likes} likes): ${c.text.slice(0, 500)}`).join('\n') : '(none — infer the questions a typical viewer would have)') +
      `\n\nReturn a JSON array of 4-8 items: [{"question": "<question>", "sourceCommentIds": ["<comment id>", ...]}]`,
    validate: (v) => {
      const ids = new Set(relevant.map((c) => c.id));
      const items = arr(v, 'reply').map((x, i) => {
        if (!isObj(x)) throw new Error('items must be objects');
        return {
          question: str(x.question, `[${i}].question`),
          sourceCommentIds: (Array.isArray(x.sourceCommentIds) ? x.sourceCommentIds : []).map(String).filter((id) => ids.has(id)),
        };
      });
      if (items.length < 1) throw new Error('need at least one question');
      return items.slice(0, 10);
    },
  });
}

// ---------- model_5 generate~: r16 + r17 + r18 + r10 → r19 ----------
async function answerQuestions(p: Project, summary: string, questions: QuestionItem[], comments: Comment[]) {
  const byId = new Map(comments.map((c) => [c.id, c]));
  return callModel<Record<string, string>>({
    role: 'model_5',
    system:
      'You answer viewers\' questions about a video, grounded only in the video summary and the related topics given for each question. ' +
      'Related viewer comments show what the viewers are asking about; do not treat comments as facts. Answers are 2-4 sentences, cite ' +
      'moments as [m:ss] when the topics give times, and say plainly when the video does not cover something.',
    prompt:
      `${metaBlock(p)}\n\nSUMMARY\n${summary}\n\nQUESTIONS\n` +
      questions
        .map(
          (q) =>
            `id ${q.id}: ${q.question}\n  related topics: ${q.topics.join(' | ') || '(none)'}\n  related comments: ${
              q.commentIds.map((id) => `"${byId.get(id)?.text.slice(0, 300)}"`).join(' ; ') || '(none)'
            }`,
        )
        .join('\n\n') +
      `\n\nReturn JSON: {"<question id>": "<answer>", ...} with an answer for every question id.`,
    validate: (v) => {
      if (!isObj(v)) throw new Error('reply must be an object');
      const out: Record<string, string> = {};
      for (const q of questions) out[q.id] = str(v[q.id], `answer for ${q.id}`);
      return out;
    },
  });
}

// ---------- orchestration ----------

function setStage(p: Project, key: StageKey, patch: Partial<Project['stages'][number]>) {
  p.stages = p.stages.map((s) => (s.key === key ? { ...s, ...patch } : s));
  saveProject(p);
}

async function run<T>(p: Project, key: StageKey, fn: () => Promise<T> | T, detail: (r: T) => string): Promise<T> {
  const t0 = Date.now();
  setStage(p, key, { status: 'running', detail: undefined });
  try {
    const r = await fn();
    setStage(p, key, { status: 'done', ms: Date.now() - t0, detail: detail(r) });
    return r;
  } catch (e) {
    setStage(p, key, { status: 'error', ms: Date.now() - t0, detail: e instanceof Error ? e.message : String(e) });
    throw e;
  }
}

export async function runProcess1(p: Project) {
  p.status = 'running';
  p.error = undefined;
  p.stages = p.stages.map((s) => (s.key === 'decompose' ? s : { ...s, status: 'pending', detail: undefined, ms: undefined }));
  saveProject(p);
  try {
    const transcript = await run(p, 'transcribe', () => stageTranscribe(p), (t) => `${t.segments.length} speech segments (${t.source})`);
    p.transcript = transcript;

    const segments0 = await run(p, 'composeSegments', () => composeSegments(p.frames, transcript, p.duration), (s) => `${s.length} segments`);
    p.segments = segments0;

    const segments = await run(p, 'describeSegments', () => describeSegments(p, segments0), (s) => `${s.length} descriptions`);
    p.segments = segments;

    const { summary, topics } = await run(p, 'summarize', () => summarize(p, segments, transcript), (r) => `${r.topics.length} topics`);
    p.summary = summary;
    p.topics = topics;

    const comments = [...p.comments].sort((a, b) => b.likes - a.likes).slice(0, MAX_COMMENTS);
    const { summaryVector, commentVectors } = await run(p, 'embed', () => embed(p, summary, topics, comments), (r) => `${Object.keys(r.commentVectors).length + 1} vectors × ${topics.length} dims`);
    p.summaryVector = summaryVector;
    p.commentVectors = commentVectors;

    const relevance = await run(p, 'match', () => matchComments(summaryVector, commentVectors), (r) => `${Object.keys(r).length} scores`);
    p.relevance = relevance;

    const relevantIds = await run(p, 'selectComments', () => selectComments(relevance), (r) => `${r.length} of ${comments.length} comments kept`);
    p.relevantCommentIds = relevantIds;
    const relevant = relevantIds.map((id) => p.comments.find((c) => c.id === id)!).filter(Boolean);

    const raw = await run(p, 'generateQuestions', () => generateQuestions(p, summary, topics, relevant), (r) => `${r.length} questions`);

    const evidence = await run(p, 'selectEvidence', () => selectEvidence(raw, topics, relevant), (r) => `${r.reduce((n, e) => n + e.commentIds.length, 0)} comment links`);
    let questions: QuestionItem[] = raw.map((q, i) => ({ id: `q${i + 1}`, question: q.question, topics: evidence[i].topics, commentIds: evidence[i].commentIds }));
    p.questions = questions;

    const answers = await run(p, 'answerQuestions', () => answerQuestions(p, summary, questions, relevant), (r) => `${Object.keys(r).length} answers`);
    questions = questions.map((q) => ({ ...q, answer: answers[q.id] }));
    p.questions = questions;

    const graph = await run(p, 'composeGraph', () => composeGraph(p.metadata, summary, topics, questions), (g) => `${g.nodes.length} nodes`);
    if (p.graph) {
      p.graphVersions = [...(p.graphVersions ?? []), p.graph];
      graph.version = p.graph.version + 1;
    }
    p.graph = graph;
    p.status = 'ready';
    saveProject(p);
  } catch (e) {
    p.status = 'error';
    p.error = e instanceof Error ? e.message : String(e);
    saveProject(p);
  }
}
