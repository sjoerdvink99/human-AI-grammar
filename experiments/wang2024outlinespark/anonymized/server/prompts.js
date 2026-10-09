// One prompt per [model …] operation in the design. Each builder takes only the
// representations present in the state that precedes the step.

const clip = (s, n) => (s.length > n ? `${s.slice(0, n)}\n[…truncated]` : s);
const MAX_DOC = 12000;

export function docBlock(doc, imagePaths = []) {
  const imgs = imagePaths.length
    ? `\nImages belonging to this document (open each with the Read tool):\n${imagePaths.map((p) => `- ${p}`).join('\n')}`
    : '';
  return `<document id="${doc.id}" title="${doc.title.replace(/"/g, "'")}">\n${clip(doc.text || '(no text; image-only document)', MAX_DOC)}${imgs}\n</document>`;
}

/* P1 [model extract]~  r1 → r2 */
export const extractPrompt = {
  system: 'You are the EXTRACTOR in a document-synthesis tool. You read one document (text and any attached images) and extract a faithful summary and its key concepts. Output strict JSON only.',
  build: (doc, imagePaths) => `${docBlock(doc, imagePaths)}

Return JSON: {"summary": string (2-3 sentences, what the document is about, including what its images show), "concepts": string[] (4-8 short noun phrases, 1-4 words, lowercase, specific to this document)}`,
};

/* P3 [model extract]~  r1 + r4 → r5 */
export const candidatesPrompt = {
  system: 'You are the SCHEMA SCOUT in a document-synthesis tool. Given a document collection and the analyst\'s current schema (dimensions with categories), propose new dimensions or categories that are grounded in the documents and not already in the schema. Output strict JSON only.',
  build: (docs, outline, dimensionIds) => `Current schema (ids in brackets):
${outline}

Collection (${docs.length} documents, excerpts):
${docs.map((d) => `### ${d.title} [${d.id}]\n${clip(d.text || '(image-only)', 1500)}`).join('\n\n')}

Propose 8-15 candidates. Each is either a new dimension (a facet along which the documents differ; parentId "root") or a new category under an existing dimension (parentId = that dimension's id from: ${dimensionIds.join(', ') || 'none yet'}).
Return JSON: {"candidates": [{"text": string (2-5 words), "kind": "dimension"|"category", "parentId": string, "rationale": string (one sentence naming documents that support it)}]}`,
};

/* P3 [model select]  r5 + r6 → r7 */
export const shortlistPrompt = {
  system: 'You are the CURATOR in a document-synthesis tool. You choose, from a list of proposed schema additions, the ones that best satisfy the analyst\'s criteria. You only select; you never invent new items. Output strict JSON only.',
  build: (candidates, criteria, outline) => `Current schema:
${outline}

Analyst criteria:
- focus: ${criteria.focus || '(none given)'}
- kind wanted: ${criteria.kind}
- attach under: ${criteria.targetId}
- at most: ${criteria.max} items

Candidates:
${candidates.map((c) => `- [${c.id}] (${c.kind}, parent ${c.parentId}) ${c.text} — ${c.rationale}`).join('\n')}

Select up to ${criteria.max} candidate ids, best first. Return JSON: {"selected": [{"candidateId": string, "reason": string (one sentence on how it meets the criteria)}]}`,
};

/* P4 [model match]  r1 + r10 → r11 + r12 */
export const matchPrompt = {
  system: 'You are the CODER in a document-synthesis tool. For each coding task you match the document to exactly one of the given categories and quote verbatim evidence from the document. Output strict JSON only.',
  build: (doc, tasks) => `${docBlock(doc)}

Coding tasks for this document:
${tasks.map((t) => `- task ${t.taskId}: dimension "${t.dimensionLabel}"${t.dimensionDescription ? ` (${t.dimensionDescription})` : ''}; categories: ${t.categories.map((c) => `[${c.id}] ${c.label}${c.description ? ` (${c.description})` : ''}`).join('; ')}`).join('\n')}

For every task choose the best-fitting category id (or null if none fits), copy one short verbatim quote (max 30 words) from the document text as evidence, and give your confidence 0-1.
Return JSON: {"matches": [{"taskId": string, "categoryId": string|null, "evidence": string, "confidence": number}]}`,
};

/* P4 / P5 [model translate]~  r11 + r12 (+ r1) → r13 */
export const explainPrompt = {
  system: 'You are the EXPLAINER in a document-synthesis tool. You turn structured coding decisions into one plain-language sentence each, explaining why the document belongs to the category, based on the evidence. Output strict JSON only.',
  build: (doc, items) => `Document: "${doc.title}"

Coding decisions:
${items.map((i) => `- ${i.taskId}: ${i.dimensionLabel} = ${i.categoryLabel}; evidence: "${i.evidence}"; confidence ${i.confidence ?? 'set by analyst'}`).join('\n')}

Return JSON: {"rationales": [{"taskId": string, "rationale": string (one sentence, max 30 words)}]}`,
};

/* P8 [model translate]~  r1 + r15 → r13_3 */
export const selectionPrompt = {
  system: 'You are the REPORTER in a document-synthesis tool. The analyst selected a group of documents on a map. For each selected document write a short paragraph for a report, highlighting what it contributes relative to the other selected documents. Output strict JSON only.',
  build: (docs) => `Selected documents:
${docs.map((d) => docBlock({ ...d, text: clip(d.text || '', 3000) })).join('\n\n')}

Return JSON: {"paragraphs": [{"docId": string, "text": string (2-4 sentences)}]}`,
};
