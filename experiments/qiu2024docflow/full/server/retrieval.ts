// process 2 / 6: question → question_embedding → aligned_document_embeddings → [tool_2 match]
import type { EmbeddingNetwork, RetrieveResponse } from '../shared/types.js';
import { docText, getCorpus } from './corpus.js';
import { chunk, getEmbeddingSet } from './embeddings.js';
import { callModelJSON } from './model/provider.js';
import { questionAlignmentPrompt, questionEncoderPrompt } from './model/prompts.js';
import { FlatIndex } from './vectorIndex.js';
import { asConcepts, clamp, Concepts, normalize, vectorize } from './vectorize.js';

const BATCH = Number(process.env.ALIGN_BATCH ?? 15);

/** [model_1 translate] question → question_embedding (query tower of the dual encoder). */
export async function encodeQuestion(question: string, network: EmbeddingNetwork) {
  const concepts = await callModelJSON(
    { role: 'model_1', model: network, prompt: questionEncoderPrompt(question) },
    (v: any) => asConcepts(v?.concepts),
  );
  return { concepts, vector: vectorize(question, concepts) };
}

/** [model_1 translate] question + document_embeddings → aligned_document_embeddings. */
export async function alignDocuments(
  question: string,
  q: Float32Array,
  docs: { id: string; text: string; vector: Float32Array }[],
  network: EmbeddingNetwork,
  onProgress: (p: number, msg: string) => void,
) {
  const alignment = new Map<string, number>();
  let done = 0;
  await Promise.all(
    chunk(docs, BATCH).map(async (b) => {
      const res = await callModelJSON(
        { role: 'model_1', model: network, prompt: questionAlignmentPrompt(question, b.map((d) => ({ id: d.id, text: d.text.slice(0, 1200) }))) },
        (v: any) => {
          if (!Array.isArray(v?.docs)) throw new Error('missing docs');
          return v.docs as { id: string; alignment: number }[];
        },
      );
      for (const r of res) alignment.set(String(r.id), clamp(Number(r.alignment)));
      done += b.length;
      onProgress(done / docs.length, `aligned ${done}/${docs.length} documents to the question`);
    }),
  );
  // a = norm((1-r)·d + r·q): each document embedding moves toward the question by its alignment r.
  return docs.map((d) => {
    const r = alignment.get(d.id) ?? 0;
    const a = new Float32Array(d.vector.length);
    for (let i = 0; i < a.length; i++) a[i] = (1 - r) * d.vector[i] + r * q[i];
    return { id: d.id, vector: normalize(a) };
  });
}

export async function retrieve(
  embeddingId: string,
  docIds: string[],
  question: string,
  onProgress: (p: number, msg: string) => void,
): Promise<RetrieveResponse> {
  const set = getEmbeddingSet(embeddingId)!;
  const corpus = getCorpus(set.corpusId);
  const byId = new Map(corpus.rows.map((r) => [r.__id, r]));
  const network = set.settings.network;
  onProgress(0, 'encoding question (model_1)');
  const { concepts, vector: q } = await encodeQuestion(question, network);
  const docs = docIds
    .filter((id) => set.vectors.has(id) && byId.has(id))
    .map((id) => ({ id, text: docText(byId.get(id)!, set.settings.textFields), vector: set.vectors.get(id)! }));
  const aligned = await alignDocuments(question, q, docs, network, onProgress);
  // [tool_2 match]
  const index = new FlatIndex();
  aligned.forEach((a) => index.add(a.id, a.vector));
  const scores = index.search(q).map((s) => ({ id: s.id, score: Math.round(s.score * 10000) / 10000 }));
  return { scores, questionConcepts: (concepts as Concepts).map((c) => c[0]) };
}
