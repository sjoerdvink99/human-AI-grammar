// Process 3 — Automatic User Insights
// (space_pages_1)* -> [model_2 translate] -> + (page_vectors_1)*
//   -> [tool_1 match] -> + (topic_chunks_1)*
//   -> [model_1 generate]~ -> + (topics_1)*
//   -> [tool_1 match] -> (topics_1)* + (supporting_chunks_1)*
//   -> [model_1 compose]~ -> (sticky_notes_1)* + (topic_summary_1)
//   -> [tool_2 translate] -> (insights_whiteboard_1)
import { callModel, asObject, asString, asArray } from '../model.ts';
import { embed } from '../embed.ts';
import { mmrRepresentative, topK } from '../vectorSearch.ts';
import { newId, now, save } from '../store.ts';
import { toLink } from './p2_qa.ts';
import type { Chunk, InsightsWidget, Space, StickyNote, WhiteboardGroup } from '../types.ts';

const N_TOPICS = 3;
const TOPIC_SAMPLE = 24;
const TOPIC_BATCH = 12;
const SUPPORT_K = 6;

export function newInsightsWidget(mode: 'auto' | 'guided', title: string, selectedPageIds: string[] = [], focusAreas: string[] = []): InsightsWidget {
  return {
    id: newId('wi_'), kind: 'insights', mode, title, createdAt: now(), status: 'running',
    selectedPageIds, focusAreas, topics: [], supporting: {}, stickyNotes: [], topicSummary: '', groups: [], followups: [],
  };
}

export function startAutoInsights(space: Space): InsightsWidget {
  const w = newInsightsWidget('auto', `Automatic insights ${space.widgets.filter((x) => x.kind === 'insights').length + 1}`);
  space.widgets.push(w);
  save();
  void runAutoInsights(space, w);
  return w;
}

function progress(w: InsightsWidget, msg: string) {
  w.progress = msg;
  save();
}

/** Ensures every chunk has a vector (model_2 translate → page_vectors). */
export async function ensurePageVectors(chunks: Chunk[]) {
  const missing = chunks.filter((c) => !c.vector);
  if (!missing.length) return;
  const vecs = await embed(missing.map((c) => c.text));
  missing.forEach((c, i) => (c.vector = vecs[i]));
}

async function runAutoInsights(space: Space, w: InsightsWidget) {
  try {
    const chunks = space.pages.flatMap((p) => p.chunks);
    if (!chunks.length) throw new Error('Add documents to the space first.');
    w.selectedPageIds = space.pages.map((p) => p.id);
    progress(w, 'Embedding pages');
    await ensurePageVectors(chunks);

    // tool_1 match: representative content → topic_chunks
    progress(w, 'Selecting representative content');
    const topicChunks = mmrRepresentative(chunks, TOPIC_SAMPLE);

    // model_1 generate: discover and update three topics across batches
    let topics: string[] = [];
    for (let i = 0; i < topicChunks.length; i += TOPIC_BATCH) {
      progress(w, `Discovering topics (${Math.min(i + TOPIC_BATCH, topicChunks.length)}/${topicChunks.length} passages)`);
      topics = await discoverTopics(space, topicChunks.slice(i, i + TOPIC_BATCH), topics);
    }
    w.topics = topics;
    save();

    // tool_1 match: topic → supporting_chunks (topic text is embedded as the search query)
    progress(w, 'Retrieving supporting passages');
    const topicVecs = await embed(topics);
    const supporting: Record<string, Chunk[]> = {};
    topics.forEach((t, i) => (supporting[t] = topK(chunks, topicVecs[i], SUPPORT_K).map((r) => r.item)));
    w.supporting = Object.fromEntries(Object.entries(supporting).map(([t, cs]) => [t, cs.map((c) => toLink(space, c))]));

    // model_1 compose → sticky_notes + topic_summary
    progress(w, 'Writing sticky notes');
    const out = await composeInsights(space, supporting, 'theme');
    // tool_2 translate → whiteboard
    applyWhiteboard(w, out.notes, out.summary, topics);
    w.status = 'done';
    w.progress = undefined;
  } catch (e) {
    w.status = 'error';
    w.error = (e as Error).message;
  }
  save();
}

async function discoverTopics(space: Space, batch: Chunk[], current: string[]): Promise<string[]> {
  const excerpts = batch.map((c, i) => `[${i + 1}] (${space.pages.find((p) => p.id === c.pageId)?.title})\n${c.text}`).join('\n\n');
  return callModel(
    {
      op: 'p3.generate',
      system: 'You are a qualitative researcher who identifies the main recurring themes in a corpus of documents (e.g. interview notes, feedback, reports).',
      prompt: `${current.length ? `Current main topics:\n${current.map((t) => `- ${t}`).join('\n')}\n\nUpdate these topics using the new excerpts below: keep topics that still hold, merge or replace topics so that exactly ${N_TOPICS} topics best cover everything seen so far.` : `Identify the ${N_TOPICS} main topics that recur across these excerpts.`}\n\nExcerpts:\n${excerpts}\n\nEach topic is a short, specific noun phrase (3-8 words).`,
      schema: {
        type: 'object',
        properties: { topics: { type: 'array', items: { type: 'string' }, minItems: N_TOPICS, maxItems: N_TOPICS } },
        required: ['topics'],
      },
    },
    (v) => {
      const topics = asArray(asObject(v).topics, 'topics').map((t) => asString(t, 'topic'));
      const uniq = [...new Set(topics)];
      if (uniq.length !== N_TOPICS) throw new Error(`expected ${N_TOPICS} distinct topics`);
      return uniq;
    },
  );
}

/**
 * model_1 compose: grouped passages → user-specific sticky notes + higher-level synthesis.
 * Shared by processes 3 (groups = discovered topics) and 4 (groups = focus areas).
 */
export async function composeInsights(space: Space, groups: Record<string, Chunk[]>, groupWord: 'theme' | 'focus area') {
  const flat: { group: string; chunk: Chunk }[] = [];
  for (const [g, cs] of Object.entries(groups)) for (const c of cs) flat.push({ group: g, chunk: c });
  const title = (c: Chunk) => space.pages.find((p) => p.id === c.pageId)?.title ?? '?';
  const groupNames = Object.keys(groups);
  const ctx = groupNames
    .map((g) => `## ${groupWord}: ${g}\n` + flat.map((f, i) => (f.group === g ? `[${i + 1}] (document: "${title(f.chunk)}")\n${f.chunk.text}` : '')).filter(Boolean).join('\n\n'))
    .join('\n\n');
  return callModel(
    {
      op: groupWord === 'theme' ? 'p3.compose' : 'p4.compose',
      system:
        'You synthesize qualitative research. Each document typically represents one user, participant, or source. You write sticky notes: short, specific, first-hand insights grounded in a single passage, attributed to the document they come from.',
      prompt: `Passages grouped by ${groupWord}:\n\n${ctx}\n\nFor each ${groupWord}, write 3-6 sticky notes. Each note is one concrete insight (max 25 words) from one specific document, citing the passage number it is based on. Notes in a group should come from different documents where possible. Then write a higher-level synthesis (3-5 sentences) of the patterns across all ${groupWord}s.\nUse the ${groupWord} names exactly as given: ${groupNames.map((g) => JSON.stringify(g)).join(', ')}.`,
      schema: {
        type: 'object',
        properties: {
          notes: {
            type: 'array',
            items: {
              type: 'object',
              properties: { group: { type: 'string', enum: groupNames }, text: { type: 'string' }, passage: { type: 'integer', minimum: 1, maximum: flat.length } },
              required: ['group', 'text', 'passage'],
            },
          },
          summary: { type: 'string' },
        },
        required: ['notes', 'summary'],
      },
    },
    (v) => {
      const o = asObject(v);
      const summary = asString(o.summary, 'summary');
      const notes: Omit<StickyNote, 'x' | 'y'>[] = asArray(o.notes, 'notes').flatMap((n) => {
        const no = asObject(n);
        const group = String(no.group);
        const text = typeof no.text === 'string' ? no.text.trim() : '';
        if (!groupNames.includes(group) || !text) return [];
        const src = flat[Number(no.passage) - 1];
        const page = src ? space.pages.find((p) => p.id === src.chunk.pageId) : undefined;
        return [{ id: newId('sn_'), theme: group, text, sourcePageId: page?.id, sourcePageTitle: page?.title, sourceExcerpt: src?.chunk.text }];
      });
      if (!notes.length) throw new Error('no valid sticky notes');
      const empty = groupNames.filter((g) => !notes.some((n) => n.theme === g));
      if (empty.length) throw new Error(`no sticky notes for: ${empty.join(', ')}`);
      return { notes, summary };
    },
  );
}

// tool_2 translate: notes → whiteboard layout (rendered by @xyflow/react in the browser)
export const NOTE_W = 200, NOTE_H = 130, GAP = 16, PAD = 20, HEADER = 44;

export function applyWhiteboard(w: InsightsWidget, notes: Omit<StickyNote, 'x' | 'y'>[], summary: string, groupOrder: string[]) {
  const groups: WhiteboardGroup[] = [];
  const placed: StickyNote[] = [];
  let x = 0;
  for (const theme of groupOrder) {
    const ns = notes.filter((n) => n.theme === theme);
    const cols = 2;
    const rows = Math.max(1, Math.ceil(ns.length / cols));
    const width = PAD * 2 + cols * NOTE_W + (cols - 1) * GAP;
    const height = HEADER + PAD + rows * NOTE_H + (rows - 1) * GAP + PAD;
    groups.push({ theme, x, y: 0, width, height });
    ns.forEach((n, i) => placed.push({ ...n, x: PAD + (i % cols) * (NOTE_W + GAP), y: HEADER + PAD + Math.floor(i / cols) * (NOTE_H + GAP) }));
    x += width + 40;
  }
  w.groups = groups;
  w.stickyNotes = placed;
  w.topicSummary = summary;
}
