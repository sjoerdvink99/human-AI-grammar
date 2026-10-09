// Process 2 — Conversational Q&A
// (space_pages_1)* + (question_1) -> [model_2 translate] -> + (query_vector_1)
//   -> [tool_1 match] -> (question_1) + (retrieved_chunks_1)*
//   -> [model_1 generate]~ -> (answer_1) + (source_links_1)*
import { callModel, asObject, asString } from '../model.ts';
import { embed } from '../embed.ts';
import { topK } from '../vectorSearch.ts';
import { newId, now, save } from '../store.ts';
import type { ChatMessage, Chunk, SourceLink, Space } from '../types.ts';

const K = 5;
const HISTORY_TURNS = 4;

export function askQuestion(space: Space, question: string): ChatMessage {
  const msg: ChatMessage = { id: newId('qa_'), question, status: 'running', askedAt: now() };
  space.chat.push(msg);
  save();
  void answerQuestion(space, msg);
  return msg;
}

export function toLink(space: Space, c: Chunk): SourceLink {
  const page = space.pages.find((p) => p.id === c.pageId);
  return { pageId: c.pageId, pageTitle: page?.title ?? '?', chunkId: c.id, excerpt: c.text };
}

async function answerQuestion(space: Space, msg: ChatMessage) {
  try {
    const chunks = space.pages.flatMap((p) => p.chunks);
    if (!chunks.some((c) => c.vector)) throw new Error('No indexed documents in this space yet.');
    // model_2 translate: question → query_vector
    const [queryVector] = await embed([msg.question]);
    // tool_1 match: top-5 chunks → retrieved_chunks
    const retrieved = topK(chunks, queryVector, K).map((r) => r.item);
    msg.retrieved = retrieved.map((c) => toLink(space, c));
    save();

    const history = space.chat
      .filter((m) => m.id !== msg.id && m.status === 'done')
      .slice(-HISTORY_TURNS)
      .map((m) => `User: ${m.question}\nAssistant: ${m.answer}`)
      .join('\n\n');
    const ctx = retrieved
      .map((c, i) => `[${i + 1}] (from "${msg.retrieved![i].pageTitle}")\n${c.text}`)
      .join('\n\n');

    // model_1 generate: answer + source_links
    const out = await callModel(
      {
        op: 'p2.generate',
        system:
          'You answer questions about the user\'s documents using only the numbered excerpts provided. Cite the excerpts you used. If the excerpts do not contain the answer, say so plainly.',
        prompt: `${history ? `Conversation so far:\n${history}\n\n` : ''}Excerpts:\n${ctx}\n\nQuestion: ${msg.question}\n\nAnswer in clear prose (Markdown allowed). Put inline citations like [1] in the answer and list the excerpt numbers you relied on in "sources".`,
        schema: {
          type: 'object',
          properties: {
            answer: { type: 'string' },
            sources: { type: 'array', items: { type: 'integer', minimum: 1, maximum: retrieved.length } },
          },
          required: ['answer', 'sources'],
        },
      },
      (v) => {
        const o = asObject(v);
        const answer = asString(o.answer, 'answer');
        const sources = (Array.isArray(o.sources) ? o.sources : [])
          .map(Number)
          .filter((n) => Number.isInteger(n) && n >= 1 && n <= retrieved.length);
        return { answer, sources: [...new Set(sources)] };
      },
    );
    msg.answer = out.answer;
    msg.sources = out.sources.map((n) => msg.retrieved![n - 1]);
    msg.status = 'done';
  } catch (e) {
    msg.status = 'error';
    msg.error = (e as Error).message;
  }
  save();
}
