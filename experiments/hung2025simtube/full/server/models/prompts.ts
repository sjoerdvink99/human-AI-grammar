// One prompt per model operation. Each prompt is built only from the representations
// present in the state that precedes the operation in design.json.
import { z } from 'zod';
import { callModel } from './llm.ts';
import type { CommentNode, GeneratedComment, PanelDialogue, Persona, ThreadPlan, VideoMetadata } from '../../shared/types.ts';

const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function metadataBlock(m: VideoMetadata) {
  return [
    `Title: ${m.title}`,
    `Description: ${m.description || '(none)'}`,
    m.tags.length ? `Tags: ${m.tags.join(', ')}` : '',
    m.category ? `Category: ${m.category}` : '',
    `Duration: ${fmtTime(m.durationSec)}`,
  ].filter(Boolean).join('\n');
}

const COMMENTER_STYLE = `Write like a real viewer in a video platform comment section: casual, specific, first person, no hashtags, no emojis unless natural for this viewer, no greetings to "the creator" by name, 1-4 sentences. Ground every remark in concrete details of the video (moments, visuals, claims, editing, thumbnail, title). Views can be positive, critical, confused, or curious, as this viewer would genuinely react. Never mention that you are an AI or a persona.`;

// ---------------------------------------------------------------------------
// model_2 generate~ : panel_dialogues* -> captions*   (vision-language model)
// ---------------------------------------------------------------------------
const CaptionOut = z.object({ caption: z.string().min(10).max(1200) });

export async function captionPanel(panel: PanelDialogue, absImage: string, readDir: string): Promise<string> {
  const out = await callModel({
    role: 'model_2',
    system: 'You are a vision-language model that describes video frames precisely and objectively.',
    prompt: `The image is a panel of ${panel.frameIndices.length} frames sampled in order (left-to-right, top-to-bottom) from a video between ${fmtTime(panel.start)} and ${fmtTime(panel.end)}.
Speech during this segment: ${panel.dialogue ? `"${panel.dialogue}"` : '(no speech detected)'}

Describe what happens in this segment in 2-4 sentences: the setting, people and objects, on-screen text, actions, and how the visuals relate to the speech. Do not speculate beyond what is visible or said.`,
    images: [absImage],
    readDirs: [readDir],
    jsonSchema: { type: 'object', properties: { caption: { type: 'string' } }, required: ['caption'] },
    validate: CaptionOut,
  });
  return out.caption.trim();
}

// ---------------------------------------------------------------------------
// model_3 generate~ : captions* + transcript + video_metadata -> summary + keywords*
// ---------------------------------------------------------------------------
const SummaryOut = z.object({
  summary: z.string().min(40).max(3000),
  keywords: z.array(z.string().min(1).max(60)).min(3).max(15),
});

export async function summarizeVideo(captions: string[], panels: PanelDialogue[], transcript: { start: number; text: string }[], meta: VideoMetadata) {
  const out = await callModel({
    role: 'model_3',
    system: 'You summarize videos from their scene descriptions, transcript, and metadata.',
    prompt: `Video metadata:
${metadataBlock(meta)}

Scene descriptions:
${captions.map((c, i) => `[${fmtTime(panels[i]?.start ?? 0)}] ${c}`).join('\n')}

Transcript:
${transcript.length ? transcript.map((s) => `[${fmtTime(s.start)}] ${s.text}`).join('\n') : '(no speech)'}

Write (1) a summary of the whole video in one paragraph of 4-7 sentences covering topic, structure, key moments, tone and style, and (2) 5-12 short keywords describing the video's content and the audience it would interest.`,
    jsonSchema: {
      type: 'object',
      properties: { summary: { type: 'string' }, keywords: { type: 'array', items: { type: 'string' } } },
      required: ['summary', 'keywords'],
    },
    validate: SummaryOut,
  });
  const keywords = [...new Set(out.keywords.map((k) => k.trim().toLowerCase()).filter(Boolean))];
  return { summary: out.summary.trim(), keywords };
}

// ---------------------------------------------------------------------------
// model_5 generate~ : selected_personas* + summary + keywords* + video_metadata + thumbnail -> primary_comments*
// ---------------------------------------------------------------------------
const CommentList = z.object({ comments: z.array(z.object({ personaId: z.string(), text: z.string().min(2).max(1500) })) });

function videoContext(summary: string, meta: VideoMetadata, keywords?: string[]) {
  return `VIDEO
${metadataBlock(meta)}
Summary: ${summary}${keywords ? `\nKeywords: ${keywords.join(', ')}` : ''}
The video's thumbnail image is attached; viewers see it before clicking.`;
}

export async function generatePrimaryComments(personas: Persona[], summary: string, keywords: string[], meta: VideoMetadata, thumbAbs: string, readDir: string): Promise<GeneratedComment[]> {
  const ids = new Set(personas.map((p) => p.id));
  const validate = CommentList.refine(
    (o) => o.comments.length === personas.length && o.comments.every((c) => ids.has(c.personaId)) && new Set(o.comments.map((c) => c.personaId)).size === personas.length,
    { message: 'exactly one comment per selected persona is required' },
  );
  const out = await callModel({
    role: 'model_5',
    system: `You simulate the audience of a video. You write comments exactly as different viewers would. ${COMMENTER_STYLE}`,
    prompt: `${videoContext(summary, meta, keywords)}

VIEWERS (write exactly one top-level comment for each, in their own voice and from their own viewpoint and interests):
${personas.map((p) => `- id=${p.id} (${p.name}): ${p.description}`).join('\n')}

Make the comments distinct from each other in content, length and attitude.`,
    images: [thumbAbs],
    readDirs: [readDir],
    jsonSchema: {
      type: 'object',
      properties: { comments: { type: 'array', items: { type: 'object', properties: { personaId: { type: 'string' }, text: { type: 'string' } }, required: ['personaId', 'text'] } } },
      required: ['comments'],
    },
    validate,
  });
  return out.comments.map((c) => ({ personaId: c.personaId, text: c.text.trim() }));
}

// ---------------------------------------------------------------------------
// model_5 generate~ : primary_comments* + selected_primary_comments* + thread_personas* + summary + keywords* + video_metadata + thumbnail -> thread_comments*
// ---------------------------------------------------------------------------
const ThreadOut = z.object({ replies: z.array(z.object({ parentId: z.string(), personaId: z.string(), text: z.string().min(2).max(1500) })) });

export async function generateThreadComments(
  primary: (GeneratedComment & { id: string })[],
  plans: ThreadPlan[],
  personas: Persona[],
  summary: string,
  keywords: string[],
  meta: VideoMetadata,
  thumbAbs: string,
  readDir: string,
): Promise<GeneratedComment[]> {
  const byId = new Map(personas.map((p) => [p.id, p]));
  const pc = new Map(primary.map((c) => [c.id, c]));
  const allowed = new Set(plans.flatMap((pl) => pl.personaIds.map((pid) => `${pl.commentId}|${pid}`)));
  const validate = ThreadOut.refine((o) => o.replies.length > 0 && o.replies.every((r) => allowed.has(`${r.parentId}|${r.personaId}`)), {
    message: 'replies must use the given thread ids and replier ids',
  });
  const out = await callModel({
    role: 'model_5',
    system: `You simulate discussion threads in a video's comment section. ${COMMENTER_STYLE} Replies respond to the comment above them (agree, push back, add information, answer a question, joke) and may reference earlier replies in the thread.`,
    prompt: `${videoContext(summary, meta, keywords)}

ALL TOP-LEVEL COMMENTS:
${primary.map((c) => `- [${c.id}] ${byId.get(c.personaId)?.name}: ${c.text}`).join('\n')}

THREADS TO WRITE (for each thread, write one reply per listed replier, in the order given):
${plans
  .map((pl) => `Thread parentId=${pl.commentId} — original comment by ${byId.get(pc.get(pl.commentId)!.personaId)?.name}: "${pc.get(pl.commentId)!.text}"
${pl.personaIds.map((pid) => `  replier personaId=${pid} (${byId.get(pid)?.name}): ${byId.get(pid)?.description}`).join('\n')}`)
  .join('\n\n')}`,
    images: [thumbAbs],
    readDirs: [readDir],
    jsonSchema: {
      type: 'object',
      properties: {
        replies: {
          type: 'array',
          items: { type: 'object', properties: { parentId: { type: 'string' }, personaId: { type: 'string' }, text: { type: 'string' } }, required: ['parentId', 'personaId', 'text'] },
        },
      },
      required: ['replies'],
    },
    validate,
  });
  return out.replies.map((r) => ({ ...r, text: r.text.trim() }));
}

// ---------------------------------------------------------------------------
// model_5 generate~ (process 2): comments + selected_comment + user_reply + summary + video_metadata + thumbnail -> generated_reply
// ---------------------------------------------------------------------------
const TextOut = z.object({ text: z.string().min(2).max(1500) });

export async function generatePersonaReply(
  thread: CommentNode,
  selected: CommentNode,
  userReply: string,
  creatorName: string,
  summary: string,
  meta: VideoMetadata,
  thumbAbs: string,
  readDir: string,
): Promise<string> {
  const lines = [thread, ...thread.replies].map((c) => `${c.isCreator ? `${creatorName} (the video's creator)` : c.author}: ${c.text}`);
  const out = await callModel({
    role: 'model_5',
    system: `You are a viewer of a video replying in its comment section. ${COMMENTER_STYLE} The video's creator has just replied to you; respond in character to what they said, staying consistent with your earlier comment. You may change your mind if their reply genuinely addresses your point, but don't become sycophantic.`,
    prompt: `${videoContext(summary, meta)}

WHO YOU ARE: ${selected.author} — ${selected.persona ?? 'a viewer of this video'}

THREAD SO FAR:
${lines.join('\n')}

Your comment the creator is replying to: "${selected.text}"
The creator's reply: "${userReply}"

Write your response to the creator.`,
    images: [thumbAbs],
    readDirs: [readDir],
    jsonSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
    validate: TextOut,
  });
  return out.text.trim();
}

// ---------------------------------------------------------------------------
// model_5 generate~ (process 3): comments + custom_persona + summary + video_metadata + thumbnail -> persona_comment
// ---------------------------------------------------------------------------
export async function generatePersonaComment(
  customPersona: string,
  existing: CommentNode[],
  summary: string,
  meta: VideoMetadata,
  thumbAbs: string,
  readDir: string,
): Promise<string> {
  const out = await callModel({
    role: 'model_5',
    system: `You simulate one specific viewer of a video and write their top-level comment. ${COMMENTER_STYLE}`,
    prompt: `${videoContext(summary, meta)}

THE VIEWER: ${customPersona}

COMMENTS ALREADY POSTED (don't repeat their points; this viewer's own angle matters most):
${existing.slice(0, 20).map((c) => `- ${c.author}: ${c.text}`).join('\n') || '(none)'}

Write this viewer's comment, reflecting what they in particular would notice, like, dislike, or ask about this video.`,
    images: [thumbAbs],
    readDirs: [readDir],
    jsonSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
    validate: TextOut,
  });
  return out.text.trim();
}
