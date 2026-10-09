// Process 3: automatic insights whiteboard.
// space_pages -> [model_2 translate] page_vectors -> [tool_1 match] topic_chunks -> [model_1 generate]~ topics
// -> [tool_1 match] supporting_chunks -> [model_1 compose]~ sticky_notes + topic_summary -> [tool_2 translate] insights_whiteboard
import type { Chunk, Whiteboard } from '../../shared/types.ts';
import { newId } from '../lib/db.ts';
import { cosine, hashVector, kmeans, topK } from '../lib/vector.ts';
import { callModel } from '../model/provider.ts';
import { composeBoard, layoutBoard, saveBoard } from './board.ts';
import { ensureSpaceIndex } from './store.ts';

export const TOPICS_PROMPT = `You name the themes of a team knowledge space. You get groups of passages; each group was clustered together by similarity. For each group, give one topic label of 2-5 words that names the shared theme (e.g. "Onboarding process", "Release risks"). Labels must be distinct from each other. Return one topic per group, in group order.`;

const TOPICS_SCHEMA = {
  type: 'object',
  properties: { topics: { type: 'array', items: { type: 'object', properties: { group: { type: 'integer' }, topic: { type: 'string' } }, required: ['group', 'topic'] } } },
  required: ['topics'],
};

/** tool_1 match: rank chunks against a text using the deterministic term vector. */
export function matchByTerms(text: string, chunks: Chunk[], vectors: number[][], k: number): Chunk[] {
  const q = hashVector(text);
  return topK(q, vectors, k)
    .filter((h) => h.score > 0)
    .map((h) => chunks[h.index]);
}

export async function generateInsights(opts: { k?: number }, log: (m: string) => void): Promise<Whiteboard> {
  const { chunks, vectors } = await ensureSpaceIndex(log);
  if (chunks.length < 2) throw new Error('Add at least two pages (or longer pages) to generate insights');

  // tool_1 match: group the page vectors and pick the passages nearest each group centre.
  const k = Math.max(2, Math.min(opts.k ?? Math.min(6, Math.max(3, Math.ceil(chunks.length / 2))), chunks.length));
  log(`Grouping ${chunks.length} passages into ${k} candidate themes (tool_1 match)…`);
  const { labels, centroids } = kmeans(vectors, k);
  const topicChunks: Chunk[][] = centroids.map((c, j) =>
    chunks
      .map((ch, i) => ({ ch, i }))
      .filter(({ i }) => labels[i] === j)
      .sort((a, b) => cosine(vectors[b.i], c) - cosine(vectors[a.i], c))
      .slice(0, 3)
      .map(({ ch }) => ch),
  ).filter((g) => g.length);

  // model_1 generate: topics
  log('Naming topics (model_1 generate)…');
  const prompt = topicChunks
    .map((g, j) => `### Group ${j}\n${g.map((c) => `- (page: ${c.pageTitle}) ${c.text.slice(0, 600)}`).join('\n')}`)
    .join('\n\n');
  const topics = await callModel<string[]>(
    { role: 'model_1', system: TOPICS_PROMPT, prompt, schema: TOPICS_SCHEMA },
    (v) => {
      const arr = (v as { topics?: { group: number; topic: string }[] }).topics;
      if (!Array.isArray(arr) || !arr.length) throw new Error('No topics');
      const names = [...new Set(arr.map((t) => String(t.topic).trim()).filter(Boolean))];
      if (!names.length) throw new Error('No topics');
      return names.slice(0, 8);
    },
  );
  log(`Topics: ${topics.join(', ')}`);

  // tool_1 match: supporting chunks per topic
  const groups = topics.map((topic) => ({ topic, chunks: matchByTerms(topic, chunks, vectors, 5) }));

  log('Composing sticky notes and topic summary (model_1 compose)…');
  const { stickyNotes, topicSummary } = await composeBoard(groups, 'Build an overview board of the most important insights in this knowledge space.');

  log('Laying out whiteboard (tool_2 translate)…');
  const board: Whiteboard = {
    id: newId(),
    kind: 'auto',
    title: `Space insights — ${new Date().toLocaleString()}`,
    createdAt: new Date().toISOString(),
    topics,
    followUps: [],
    ...layoutBoard(stickyNotes, topicSummary, topics),
  };
  saveBoard(board);
  return board;
}
