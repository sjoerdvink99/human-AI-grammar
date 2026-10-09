// Documents mode — processes 1–5. Names follow the design's identifiers (rN in comments).
import { callModelValidated } from '../model1.js';
import { embed } from '../model2.js';
import { chunk } from '../tools/text.js';
import { topKPassages, groupBySimilarity, joinLabels, matchThemes } from '../tools/tool1_match.js';
import { layoutMap } from '../tools/tool2_layout.js';
import { state } from '../state.js';

const norm = (s) => String(s).replace(/\s+/g, ' ').trim().toLowerCase();

async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) { const j = i++; out[j] = await fn(items[j], j); }
  }));
  return out;
}

// ---------------------------------------------------------------- P1
// (r1: artifact language)* -> [model_1 compose]~ -> r1* + (r2: artifact language)*
export async function p1_summarize() {
  const docs = state.documents;
  if (!docs.length) throw new Error('No documents loaded');
  const batches = [];
  for (let i = 0; i < docs.length; i += 10) batches.push(docs.slice(i, i + 10));
  const results = await pool(batches, 3, (batch) => callModelValidated({
    system: 'You write faithful, concise summaries of documents. Use only information in each document.',
    prompt: `Summarize each document below in 2–3 sentences (max 60 words). Return one summary per document id.\n\n${batch.map((d) => `### id: ${d.id}\nTitle: ${d.title}\n${d.text.slice(0, 6000)}`).join('\n\n')}`,
    schema: { type: 'object', properties: { summaries: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, summary: { type: 'string' } }, required: ['id', 'summary'] } } }, required: ['summaries'] },
  }, (out) => {
    const ids = new Set(batch.map((d) => d.id));
    const got = out.summaries.filter((s) => ids.has(s.id) && s.summary.trim());
    if (got.length !== ids.size) throw new Error(`expected ${ids.size} summaries with the given ids, got ${got.length}`);
    return got;
  }));
  state.summaries = Object.fromEntries(results.flat().map((s) => [s.id, s.summary.trim()]));
  return state.summaries;
}

// ---------------------------------------------------------------- P2
// r1* + (r3: instruction language) -> [model_2 translate] -> + (r4: artifact numeric)
// -> [tool_1 match] -> r3 + (r5: artifact language)* -> [model_1 generate]~ -> (r6: artifact language) + (r7: selection record)*
export async function p2_ask(question, k = 6) {
  if (!String(question).trim()) throw new Error('Question is empty');
  const passages = state.documents.flatMap((d) => chunk(d.text).map((text, i) => ({ passage_id: `${d.id}#${i + 1}`, doc_id: d.id, title: d.title, text })));
  if (!passages.length) throw new Error('No documents loaded');
  const [r4] = await embed([question]); // model_2 translate
  const passageVecs = await embed(passages.map((p) => `${p.title}. ${p.text}`)); // index used by tool_1
  const r5 = topKPassages(r4, passages, passageVecs, k); // tool_1 match
  const byId = new Map(r5.map((p) => [p.passage_id, p]));
  const out = await callModelValidated({
    system: 'You answer questions using only the provided passages. If the passages do not contain the answer, say so. Cite passages inline as [passage_id].',
    prompt: `Question: ${question}\n\nPassages:\n${r5.map((p) => `[${p.passage_id}] (${p.title})\n${p.text}`).join('\n\n')}\n\nReturn the answer and, for every claim, a citation with the passage_id and an exact verbatim quote (a short span copied character-for-character from that passage).`,
    schema: { type: 'object', properties: { answer: { type: 'string' }, citations: { type: 'array', items: { type: 'object', properties: { passage_id: { type: 'string' }, quote: { type: 'string' } }, required: ['passage_id', 'quote'] } } }, required: ['answer', 'citations'] },
  }, (o) => {
    if (!o.answer?.trim()) throw new Error('empty answer');
    return o;
  });
  // validate r7: citations must point into r5 and quote verbatim text
  const r7 = [];
  const rejected = [];
  for (const c of out.citations) {
    const p = byId.get(c.passage_id);
    if (p && c.quote.trim() && norm(p.text).includes(norm(c.quote))) r7.push({ passage_id: p.passage_id, doc_id: p.doc_id, title: p.title, quote: c.quote.trim() });
    else rejected.push(c);
  }
  return { question, passages: r5.map(({ score, ...p }) => ({ ...p, score: Number(score.toFixed(3)) })), answer: out.answer, citations: r7, rejectedCitations: rejected.length };
}

// ---------------------------------------------------------------- shared compose (P3 and P4)
// r11* / r17* -> [model_1 compose]~ -> (r12: artifact language)* + (r13: artifact language)
async function composeTopics(labeled) {
  const out = await callModelValidated({
    system: 'You describe topics in a document collection. Be specific and grounded in the documents provided.',
    prompt: `Each topic below has a label and the documents assigned to it. For each topic write a 2–3 sentence summary of what its documents say (max 70 words), keeping the label exactly as given. Then write a 3–4 sentence overview of the whole collection that relates the topics to each other.\n\n${labeled.map((g) => `## Topic: ${g.label}\n${g.texts.map((t) => `- ${t}`).join('\n')}`).join('\n\n')}`,
    schema: { type: 'object', properties: { topics: { type: 'array', items: { type: 'object', properties: { label: { type: 'string' }, summary: { type: 'string' } }, required: ['label', 'summary'] } }, overview: { type: 'string' } }, required: ['topics', 'overview'] },
  }, (o) => {
    const map = new Map(o.topics.map((t) => [norm(t.label), t.summary]));
    const missing = labeled.filter((g) => !map.get(norm(g.label)));
    if (missing.length) throw new Error(`missing summaries for: ${missing.map((g) => g.label).join(', ')}`);
    if (!o.overview?.trim()) throw new Error('empty overview');
    return { topics: labeled.map((g) => ({ label: g.label, summary: map.get(norm(g.label)).trim(), doc_ids: g.doc_ids })), overview: o.overview.trim() };
  });
  return out;
}

function storeMap(kind, r12, r13, r14, extra = {}) {
  const version = state.maps.length + 1;
  const entry = { version, kind, createdAt: new Date().toISOString(), topics: r12, overview: r13, map: r14, ...extra };
  state.maps.push(entry);
  return entry;
}

// ---------------------------------------------------------------- P3
export async function p3_buildMap(k) {
  const docs = state.documents;
  if (docs.length < 2) throw new Error('Need at least 2 documents');
  k = Number(k) || Math.max(2, Math.min(8, Math.round(Math.sqrt(docs.length))));
  const r8 = await embed(docs.map((d) => `${d.title}. ${d.text}`)); // model_2 translate
  const r9 = groupBySimilarity(docs, r8, k); // tool_1 match
  const r10 = await callModelValidated({ // model_1 generate~
    system: 'You name clusters of documents with short, distinctive topic labels.',
    prompt: `Give each group of documents a distinctive topic label of 2–5 words. Labels must be unique.\n\n${r9.map((g) => `## Group ${g.group}\n${g.texts.map((t) => `- ${t.slice(0, 400)}`).join('\n')}`).join('\n\n')}`,
    schema: { type: 'object', properties: { labels: { type: 'array', items: { type: 'object', properties: { group: { type: 'integer' }, label: { type: 'string' } }, required: ['group', 'label'] } } }, required: ['labels'] },
  }, (o) => {
    const labels = r9.map((g) => o.labels.find((l) => l.group === g.group)?.label?.trim());
    if (labels.some((l) => !l)) throw new Error('a group has no label');
    if (new Set(labels.map(norm)).size !== labels.length) throw new Error('labels must be unique');
    if (labels.some((l) => l.split(/\s+/).length > 7)) throw new Error('labels must be at most 5 words');
    return labels;
  });
  const r11 = joinLabels(r10, r9, docs); // tool_1 match
  const { topics: r12, overview: r13 } = await composeTopics(r11); // model_1 compose~
  const r14 = layoutMap(r12, r13, docs); // tool_2 translate
  return storeMap('automatic', r12, r13, r14, { k });
}

// ---------------------------------------------------------------- P4
// r1* -> [human select] -> + (r15: selection record)* -> [human specify] -> + (r16: instruction language)*
// -> [tool_1 match] -> r16* + (r17: artifact language)* -> [model_1 compose]~ -> r12_2* + r13_2 -> [tool_2 translate] -> r14_2
export async function p4_themeMap(selection, themes) {
  const ids = (selection || []).map((s) => s.doc_id).filter((id) => state.documents.some((d) => d.id === id));
  const r16 = [...new Set((themes || []).map((t) => String(t).trim()).filter(Boolean))];
  if (!ids.length) throw new Error('Select at least one document');
  if (!r16.length) throw new Error('Specify at least one theme');
  const r17 = matchThemes(state.documents, ids, r16); // tool_1 match
  const { topics: r12, overview: r13 } = await composeTopics(r17); // model_1 compose~
  const r14 = layoutMap(r12, r13, state.documents); // tool_2 translate
  return storeMap('themed', r12, r13, r14, { themes: r16, selection: ids });
}

// ---------------------------------------------------------------- P5
// (r14: artifact spatial) + (r18: instruction language) -> [model_1 generate]~ -> (r19: artifact language)
export async function p5_askMap(version, question) {
  const entry = state.maps.find((m) => m.version === Number(version)) || state.maps.at(-1);
  if (!entry) throw new Error('Build a map first');
  if (!String(question).trim()) throw new Error('Question is empty');
  const m = entry.map;
  const mapDesc = {
    overview: m.overview,
    canvas: { width: m.width, height: m.height },
    topics: m.topics.map((t) => ({ label: t.label, summary: t.summary, x: Math.round(t.x), y: Math.round(t.y), radius: Math.round(t.r), documents: m.docs.filter((d) => t.doc_ids.includes(d.doc_id)).map((d) => d.title) })),
  };
  const out = await callModelValidated({
    system: 'You answer questions about a topic map of a document collection. The map places topics as circles on a 2-D canvas; nearby topics have similar content and larger circles contain more documents. Answer only from the map.',
    prompt: `Map (JSON):\n${JSON.stringify(mapDesc, null, 1)}\n\nQuestion: ${question}\n\nAnswer concisely, naming the relevant topics.`,
    schema: { type: 'object', properties: { answer: { type: 'string' } }, required: ['answer'] },
  }, (o) => { if (!o.answer?.trim()) throw new Error('empty answer'); return o; });
  return { version: entry.version, question, answer: out.answer.trim() };
}
