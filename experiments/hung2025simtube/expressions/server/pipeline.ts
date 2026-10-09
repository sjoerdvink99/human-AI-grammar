// Process 1 (simulate comment section), process 2 (reply to a comment), process 3 (custom persona comment).
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { callModel } from './model.ts';
import { transcribe } from './asr.ts';
import { embedTexts, embeddingEngine, meanVector } from './embed.ts';
import { loadPersonas } from './personas.ts';
import { getProject, projectDir, saveProject } from './store.ts';
import {
  addReply, addTopLevel, composeComments, composePanels, decomposeVideo, matchPersonas,
  newComment, seededRandom, selectPersonas, selectThreads, threadRoot,
} from './tools.ts';
import type { Comment, Panel, PipelineSettings, Persona, Project, Run, StageId, StageStatus, VideoMetadata } from './types.ts';

export const DEFAULT_SETTINGS: PipelineSettings = { maxFrames: 12, topK: 8, threads: 3, repliesPerThread: 3 };

const STAGES: [StageId, string, string][] = [
  ['decompose', 'Split video into frames and audio', 'tool_1 decompose'],
  ['transcribe', 'Transcribe audio', 'model_1 translate'],
  ['panels', 'Pair frames with dialogue', 'tool_1 compose'],
  ['captions', 'Caption each panel', 'model_2 generate'],
  ['summary', 'Summarize video and extract keywords', 'model_3 generate'],
  ['embed', 'Embed keywords and personas', 'model_4 translate'],
  ['match', 'Score personas against keywords', 'tool_2 match'],
  ['select_personas', 'Pick the best-matching personas', 'tool_2 select'],
  ['primary_comments', 'Write top-level comments', 'model_5 generate'],
  ['select_threads', 'Pick comments that get replies', 'tool_3 select'],
  ['thread_comments', 'Write reply threads', 'model_5 generate'],
  ['compose', 'Assemble comment section', 'tool_3 compose'],
];

function metaBlock(m: VideoMetadata) {
  return [
    `Title: ${m.title}`,
    `Channel: ${m.channel || '(unnamed channel)'}`,
    `Category: ${m.category || '(none)'}`,
    `Tags: ${m.tags.join(', ') || '(none)'}`,
    `Duration: ${Math.round(m.duration)} s`,
    `Description:\n${m.description || '(empty)'}`,
  ].join('\n');
}

const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// ---------- model_2: captions ----------
const CaptionsOut = z.object({ captions: z.array(z.object({ panel: z.number().int(), caption: z.string().min(1) })) });

async function generateCaptions(dir: string, panels: Panel[], meta: VideoMetadata): Promise<string[]> {
  const batches: Panel[][] = [];
  for (let i = 0; i < panels.length; i += 6) batches.push(panels.slice(i, i + 6));
  const results = await Promise.all(
    batches.map((batch) =>
      callModel({
        role: 'model_2',
        system: 'You describe video frames for a downstream summarizer. Be concrete and factual; describe only what is visible and said.',
        prompt:
          `These are panels from the video "${meta.title}". Each panel is one frame plus the speech heard around it.\n` +
          'Write one caption (1–2 sentences) per panel that describes what happens: the visible scene, people, objects, on-screen text, and what is being said.\n\n' +
          batch.map((p, k) => `Panel ${p.index} [image ${k + 1}] (${fmtTime(p.start)}–${fmtTime(p.end)}) dialogue: ${p.dialogue ? `"${p.dialogue}"` : '(no speech)'}`).join('\n'),
        images: batch.map((p) => path.join(dir, p.frame.file)),
        jsonSchema: {
          type: 'object',
          properties: { captions: { type: 'array', items: { type: 'object', properties: { panel: { type: 'integer' }, caption: { type: 'string' } }, required: ['panel', 'caption'] } } },
          required: ['captions'],
        },
        validate: CaptionsOut,
      }),
    ),
  );
  const byPanel = new Map(results.flatMap((r) => r.captions).map((c) => [c.panel, c.caption]));
  return panels.map((p) => byPanel.get(p.index) ?? '(no caption)');
}

// ---------- model_3: summary + keywords ----------
const SummaryOut = z.object({
  summary: z.string().min(20),
  keywords: z.array(z.string().min(1)).min(3).max(15),
});

async function generateSummary(run: Run, dir: string) {
  const captions = run.captions!;
  const panels = run.panel_dialogues!;
  return callModel({
    role: 'model_3',
    system: 'You summarize videos for audience research. Use only the information given.',
    prompt:
      `Video metadata:\n${metaBlock(run.video_metadata)}\n\n` +
      `Scene captions in order:\n${panels.map((p, i) => `${fmtTime(p.start)} ${captions[i]}`).join('\n')}\n\n` +
      `Full transcript:\n${run.transcript!.text || '(no speech)'}\n\n` +
      (run.thumbnail ? 'The thumbnail image is attached as [image 1].\n\n' : '') +
      'Write a 3–5 sentence summary of the video content, and 5–12 short topic keywords (1–3 words each) that describe what the video is about and who would be interested in it.',
    images: run.thumbnail ? [path.join(dir, run.thumbnail)] : [],
    jsonSchema: {
      type: 'object',
      properties: { summary: { type: 'string' }, keywords: { type: 'array', items: { type: 'string' } } },
      required: ['summary', 'keywords'],
    },
    validate: SummaryOut,
  });
}

// ---------- model_5: the commenter role (shared by every comment-writing step) ----------
const COMMENTER_SYSTEM =
  'You simulate realistic viewers writing in the comment section of an online video platform. ' +
  'Each comment must sound like the given persona: their interests, knowledge, tone and typical length. ' +
  'Comments react to the specific content of the video (refer to concrete moments, claims, or the thumbnail/title where natural). ' +
  'Vary length (a few words to a short paragraph), style and sentiment, include honest critique as well as praise. ' +
  'Never mention being an AI, a persona, or a simulation. No hashtags spam, no harassment.';

function videoContext(run: Run) {
  return `VIDEO\n${metaBlock(run.video_metadata)}\n\nSummary: ${run.summary}\nKeywords: ${(run.keywords ?? []).join(', ')}`;
}

const PrimaryOut = z.object({ comments: z.array(z.object({ personaId: z.string(), text: z.string().min(1) })) });

async function generatePrimaryComments(run: Run, dir: string): Promise<Comment[]> {
  const personas = run.selected_personas!;
  const out = await callModel({
    role: 'model_5',
    system: COMMENTER_SYSTEM,
    prompt:
      `${videoContext(run)}\n\n` +
      (run.thumbnail ? 'The thumbnail is attached as [image 1].\n\n' : '') +
      `VIEWERS\n${personas.map((p) => `- id=${p.id} @${p.name}: ${p.description}`).join('\n')}\n\n` +
      'Write exactly one top-level comment for each viewer above, as that viewer would post it after watching the video.',
    images: run.thumbnail ? [path.join(dir, run.thumbnail)] : [],
    jsonSchema: {
      type: 'object',
      properties: { comments: { type: 'array', items: { type: 'object', properties: { personaId: { type: 'string' }, text: { type: 'string' } }, required: ['personaId', 'text'] } } },
      required: ['comments'],
    },
    validate: PrimaryOut,
  });
  const rnd = seededRandom(run.id);
  const scores = new Map(run.persona_scores!.map((s) => [s.personaId, s.score]));
  const byId = new Map(personas.map((p) => [p.id, p]));
  const seen = new Set<string>();
  // enforce: one comment per selected persona, only selected personas
  return out.comments
    .filter((c) => byId.has(c.personaId) && !seen.has(c.personaId) && seen.add(c.personaId))
    .map((c) =>
      newComment({
        parentId: null,
        author: byId.get(c.personaId)!.name,
        personaId: c.personaId,
        isCreator: false,
        text: c.text.trim(),
        likes: Math.round(Math.max(0, scores.get(c.personaId) ?? 0) * 200 * (0.3 + rnd() * 1.7)),
        origin: 'primary',
      }),
    );
}

const ThreadOut = z.object({
  replies: z.array(z.object({ commentId: z.string(), personaId: z.string(), text: z.string().min(1) })),
});

async function generateThreadComments(run: Run): Promise<Comment[]> {
  const personas = new Map(run.selected_personas!.map((p) => [p.id, p]));
  const primary = new Map(run.primary_comments!.map((c) => [c.id, c]));
  const threads = run.selected_primary_comments!.map((id) => {
    const c = primary.get(id)!;
    const repliers = run.thread_personas![id].map((pid) => personas.get(pid)!);
    return (
      `THREAD on comment id=${id} by @${c.author}: "${c.text}"\n` +
      `Repliers in this order:\n${repliers.map((p) => `  - id=${p.id} @${p.name}: ${p.description}`).join('\n')}`
    );
  });
  const out = await callModel({
    role: 'model_5',
    system: COMMENTER_SYSTEM,
    prompt:
      `${videoContext(run)}\n\nOther top-level comments on the video:\n` +
      run.primary_comments!.map((c) => `- @${c.author}: ${c.text}`).join('\n') +
      `\n\n${threads.join('\n\n')}\n\n` +
      'For each thread, write one reply per listed replier, in the given order. Each reply responds to the comment and to earlier replies in its thread (agree, disagree, joke, answer a question, add information). Start a reply with @name when it addresses someone specific.',
    jsonSchema: {
      type: 'object',
      properties: {
        replies: { type: 'array', items: { type: 'object', properties: { commentId: { type: 'string' }, personaId: { type: 'string' }, text: { type: 'string' } }, required: ['commentId', 'personaId', 'text'] } },
      },
      required: ['replies'],
    },
    validate: ThreadOut,
  });
  const rnd = seededRandom(run.id + 'threads');
  return out.replies
    .filter((r) => run.thread_personas![r.commentId]?.includes(r.personaId))
    .map((r) =>
      newComment({
        parentId: r.commentId,
        author: personas.get(r.personaId)!.name,
        personaId: r.personaId,
        isCreator: false,
        text: r.text.trim(),
        likes: Math.floor(rnd() * 25),
        origin: 'thread',
      }),
    );
}

// ---------- process 1 ----------
export function startRun(project: Project, settings: PipelineSettings = DEFAULT_SETTINGS): Run {
  const run: Run = {
    id: randomUUID().slice(0, 8),
    createdAt: new Date().toISOString(),
    status: 'running',
    stages: STAGES.map(([id, label, actor]) => ({ id, label, actor, status: 'pending' }) as StageStatus),
    video_metadata: structuredClone(project.video_metadata),
    thumbnail: project.thumbnail,
  };
  project.runs.push(run);
  saveProject(project);
  executeRun(project, run, settings).catch((e) => {
    run.status = 'error';
    run.error = (e as Error).message;
    saveProject(project);
  });
  return run;
}

async function executeRun(project: Project, run: Run, settings: PipelineSettings) {
  const dir = projectDir(project.id);
  const runDir = path.join(dir, `run_${run.id}`);
  const rel = (f: string) => `run_${run.id}/${f}`;
  const stage = async <T>(id: StageId, fn: () => Promise<T>): Promise<T> => {
    const s = run.stages.find((x) => x.id === id)!;
    s.status = 'running';
    s.startedAt = new Date().toISOString();
    saveProject(project);
    try {
      const v = await fn();
      s.status = 'done';
      s.finishedAt = new Date().toISOString();
      saveProject(project);
      return v;
    } catch (e) {
      s.status = 'error';
      s.error = (e as Error).message;
      throw e;
    }
  };

  // P1.1 tool_1 decompose
  const { duration, audio } = await stage('decompose', async () => {
    fs.mkdirSync(runDir, { recursive: true });
    const r = await decomposeVideo(path.join(dir, project.video), runDir, settings.maxFrames);
    if (!r.frames.length) throw new Error('Could not extract any frames from the video.');
    run.frames = r.frames.map((f) => ({ ...f, file: rel(f.file) }));
    run.audio = r.audio ? rel(r.audio) : undefined;
    run.video_metadata.duration = r.duration;
    if (!project.video_metadata.duration) project.video_metadata.duration = r.duration;
    return r;
  });

  // P1.2 model_1 translate
  run.transcript = await stage('transcribe', () => transcribe(audio ? path.join(runDir, audio) : null));

  // P1.3 tool_1 compose
  run.panel_dialogues = await stage('panels', async () => composePanels(run.frames!, run.transcript!, duration));

  // P1.4 model_2 generate
  run.captions = await stage('captions', () => generateCaptions(dir, run.panel_dialogues!, run.video_metadata));

  // P1.5 model_3 generate
  await stage('summary', async () => {
    const s = await generateSummary(run, dir);
    run.summary = s.summary.trim();
    run.keywords = [...new Set(s.keywords.map((k) => k.trim().toLowerCase()).filter(Boolean))];
  });

  // P1.6 model_4 translate
  const personas = loadPersonas();
  run.personas_snapshot = personas;
  const { keywordEmbedding, personaEmbeddings } = await stage('embed', async () => {
    const kw = await embedTexts(run.keywords!);
    const pe = await embedTexts(personas.map((p) => p.description));
    run.keyword_embedding_dims = kw[0]?.length;
    run.embedding_engine = embeddingEngine;
    return { keywordEmbedding: meanVector(kw), personaEmbeddings: pe };
  });

  // P1.7 tool_2 match
  run.persona_scores = await stage('match', async () => matchPersonas(keywordEmbedding, personaEmbeddings, personas));

  // P1.8 tool_2 select
  run.selected_personas = await stage('select_personas', async () => selectPersonas(run.persona_scores!, personas, settings.topK));

  // P1.9 model_5 generate
  run.primary_comments = await stage('primary_comments', async () => {
    const c = await generatePrimaryComments(run, dir);
    if (!c.length) throw new Error('The model returned no valid comments.');
    return c;
  });

  // P1.10 tool_3 select
  await stage('select_threads', async () => {
    const s = selectThreads(run.primary_comments!, run.selected_personas!, settings.threads, settings.repliesPerThread, run.id);
    run.selected_primary_comments = s.selected_primary_comments;
    run.thread_personas = s.thread_personas;
  });

  // P1.11 model_5 generate
  run.thread_comments = await stage('thread_comments', () => generateThreadComments(run));

  // P1.12 tool_3 compose
  run.comments = await stage('compose', async () => composeComments(run.primary_comments!, run.thread_comments!));
  run.status = 'done';
  saveProject(project);
}

// ---------- process 2: reply to a comment ----------
const ReplyOut = z.object({ text: z.string().min(1) });

export async function replyToComment(projectId: string, runId: string, selectedCommentId: string, userReplyText: string) {
  const { project, run } = findRun(projectId, runId);
  const comments = run.comments!;
  const selected = comments.find((c) => c.id === selectedCommentId);
  if (!selected) throw new Error('Selected comment not found.');
  const root = threadRoot(comments, selected.id)!;
  // The persona who answers: author of the selected comment, or the thread starter if the creator was selected.
  const responderId = selected.personaId ?? root.personaId;
  const responder = (run.personas_snapshot ?? []).find((p) => p.id === responderId);
  if (!responder) throw new Error('No persona available to respond in this thread.');
  const thread = comments.filter((c) => c.id === root.id || c.parentId === root.id);

  const userReply = newComment({
    parentId: root.id,
    author: run.video_metadata.channel || 'Creator',
    personaId: null,
    isCreator: true,
    text: userReplyText.trim(),
    origin: 'creator_reply',
  });
  const out = await callModel({
    role: 'model_5',
    system: COMMENTER_SYSTEM,
    prompt:
      `${videoContext(run)}\n\nYOU ARE @${responder.name}: ${responder.description}\n\n` +
      `Thread so far:\n${thread.map((c) => `- @${c.author}${c.isCreator ? ' (video creator)' : ''}: ${c.text}`).join('\n')}\n\n` +
      `The video creator just replied to @${selected.author}'s comment ("${selected.text}"):\n"${userReply.text}"\n\n` +
      `Write @${responder.name}'s reply to the creator. Stay in character; react to what the creator actually said.`,
    jsonSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
    validate: ReplyOut,
  });
  const generated = newComment({
    parentId: root.id,
    author: responder.name,
    personaId: responder.id,
    isCreator: false,
    text: out.text.trim(),
    origin: 'generated_reply',
  });
  run.comments = addReply(run.comments!, userReply, generated); // compose onto the latest graph
  saveProject(project);
  return { userReply, generated, comments: run.comments };
}

// ---------- process 3: comment from a custom persona ----------
const CustomOut = z.object({ name: z.string().min(1).max(40), text: z.string().min(1) });

export async function customPersonaComment(projectId: string, runId: string, customPersona: string) {
  const { project, run } = findRun(projectId, runId);
  const dir = projectDir(project.id);
  const out = await callModel({
    role: 'model_5',
    system: COMMENTER_SYSTEM,
    prompt:
      `${videoContext(run)}\n\n` +
      (run.thumbnail ? 'The thumbnail is attached as [image 1].\n\n' : '') +
      `Existing comments (for context, do not repeat them):\n${(run.comments ?? []).filter((c) => !c.parentId).slice(0, 15).map((c) => `- @${c.author}: ${c.text}`).join('\n')}\n\n` +
      `NEW VIEWER described by the creator:\n${customPersona}\n\n` +
      'Give this viewer a plausible username (no spaces, max 24 characters) and write the top-level comment they would post.',
    images: run.thumbnail ? [path.join(dir, run.thumbnail)] : [],
    jsonSchema: { type: 'object', properties: { name: { type: 'string' }, text: { type: 'string' } }, required: ['name', 'text'] },
    validate: CustomOut,
  });
  const persona: Persona = { id: `c_${randomUUID().slice(0, 6)}`, name: out.name.replace(/\s+/g, '').slice(0, 24), description: customPersona.trim(), custom: true };
  run.personas_snapshot = [...(run.personas_snapshot ?? []), persona];
  const comment = newComment({ parentId: null, author: persona.name, personaId: persona.id, isCreator: false, text: out.text.trim(), origin: 'custom_persona' });
  run.comments = addTopLevel(run.comments ?? [], comment);
  saveProject(project);
  return { persona, comment, comments: run.comments };
}

function findRun(projectId: string, runId: string) {
  const project = getProject(projectId);
  if (!project) throw new Error('Project not found.');
  const run = project.runs.find((r) => r.id === runId);
  if (!run || run.status !== 'done' || !run.comments) throw new Error('Run not found or not finished.');
  return { project, run };
}
