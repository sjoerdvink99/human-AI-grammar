// One prompt per model operation in the design. Each prompt is built only from the representations
// present in the state that precedes the operation.

export interface DocInput {
  id: string;
  text: string;
}

const docBlock = (docs: DocInput[]) =>
  docs.map((d) => `<doc id="${d.id}">\n${d.text}\n</doc>`).join('\n');

/** process 1, [model_1 translate]: corpus + embedding_settings → document_embeddings (document tower). */
export const documentEncoderPrompt = (docs: DocInput[]) => `You are the DOCUMENT ENCODER of a dual-encoder biomedical retrieval model.
For each document, output the 8-15 biomedical concepts that best characterize its content, as short
canonical lowercase terms (diseases, interventions, populations, outcomes, methods, organisms, genes).
Expand abbreviations (e.g. "sars-cov-2" also as "covid-19"), include useful synonyms, and give each a
weight from 0.1 to 1.0 for how central it is to the document.

${docBlock(docs)}

Return ONLY JSON: {"docs":[{"id":"<id>","concepts":[["term",weight], ...]}, ...]} with one entry per document id.`;

/** process 2/6, [model_1 translate]: question → question_embedding (query tower). */
export const questionEncoderPrompt = (question: string) => `You are the QUESTION ENCODER of a dual-encoder biomedical retrieval model.
Translate the question into the 6-15 biomedical concepts a relevant document would contain, as short
canonical lowercase terms with synonyms and expanded abbreviations, each with a weight 0.1-1.0.

Question: ${question}

Return ONLY JSON: {"concepts":[["term",weight], ...]}`;

/** process 2/6, [model_1 translate]: question + question_embedding + document_embeddings → aligned_document_embeddings. */
export const questionAlignmentPrompt = (question: string, docs: DocInput[]) => `You are the QUESTION-CONDITIONED ALIGNMENT head of a biomedical dual-encoder retrieval model.
For each document, estimate how strongly the document's content should be pulled toward the question:
alignment = 0.0 (document does not address the question) to 1.0 (document directly answers it).
Judge only from the document text.

Question: ${question}

${docBlock(docs)}

Return ONLY JSON: {"docs":[{"id":"<id>","alignment":0.0}, ...]} with one entry per document id.`;

/** process 5/6, [model_2 extract]: retrieved_documents + category_question → answers. */
export const extractiveQAPrompt = (question: string, docs: DocInput[]) => `You are an EXTRACTIVE biomedical question-answering model.
For each document, copy the span (2-12 words) from the document text that best answers the question,
as it applies to that document (e.g. the specific route, drug, outcome, population or finding it reports).
Prefer the most specific noun phrase. Give an answer whenever the document addresses the question even
partially. The answer MUST be copied verbatim, character for character, from the document. Return an empty
string only if the document is unrelated to the question.

Question: ${question}

${docBlock(docs)}

Return ONLY JSON: {"answers":[{"id":"<id>","answer":"<verbatim span or empty>"}, ...]} with one entry per document id.`;

/** process 5/6, [model_2 translate]: answers → answer_embeddings. */
export const answerEncoderPrompt = (question: string, answers: DocInput[]) => `You are the ANSWER ENCODER of a biomedical question-answering model.
Each item is an answer phrase to the question below. Translate each answer into 2-6 canonical lowercase
biomedical concept terms (normalize synonyms, spelling and abbreviations so that answers meaning the same
thing get the same terms), each with a weight 0.1-1.0.

Question: ${question}

${answers.map((a) => `<answer id="${a.id}">${a.text}</answer>`).join('\n')}

Return ONLY JSON: {"answers":[{"id":"<id>","concepts":[["term",weight], ...]}, ...]} with one entry per answer id.`;
