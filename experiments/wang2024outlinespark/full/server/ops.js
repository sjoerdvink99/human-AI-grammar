// One function per [model op] in the design. Each builds its prompt only from the
// representations in the preceding state and validates the output against the representation.
import { callModel } from './model.js';
import { cellToPrompt } from './notebook.js';

const JSON_ONLY = 'Respond with a single JSON value and nothing else. No prose, no code fences.';
const str = (v) => (typeof v === 'string' ? v.trim() : '');
const chunk = (arr, n) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));

/** Process 1 — [model extract]~ : notebook_cells → cell_keywords (≤5 per cell). */
export async function extractCellKeywords(cells) {
  const batches = chunk(cells, 30);
  const results = await Promise.all(batches.map(async (batch) => {
    const out = await callModel({
      system: `You summarize Jupyter notebook cells for a visual overview. For each cell, give up to five short, representative keywords (1–3 words each) describing what the cell does or shows — e.g. the dataset, method, variable, or chart. ${JSON_ONLY}`,
      prompt: `Cells:\n\n${batch.map((c) => cellToPrompt(c, 1200)).join('\n\n')}\n\nReturn {"cells":[{"index":<cell index>,"keywords":["…"]}]} with one entry per cell above.`,
    });
    return Array.isArray(out?.cells) ? out.cells : [];
  }));
  const byIndex = new Map(results.flat().map((r) => [Number(r.index), r.keywords]));
  // Validation: exactly one list per cell, at most five non-empty unique keywords.
  return cells.map((c) => {
    const kws = Array.isArray(byIndex.get(c.index)) ? byIndex.get(c.index) : [];
    return [...new Set(kws.map(str).filter(Boolean))].slice(0, 5);
  });
}

/** Process 3 — [model extract]~ : notebook_cells → candidate_topics. */
export async function extractCandidateTopics(cells) {
  const out = await callModel({
    system: `You help a data scientist plan a presentation about their computational notebook. Extract candidate presentation topics and subtopics that the notebook's content could support (e.g. motivation, data, methods, specific analyses, results, limitations). Topic titles are short slide-style phrases (2–7 words). ${JSON_ONLY}`,
    prompt: `Notebook:\n\n${cells.map((c) => cellToPrompt(c, 800)).join('\n\n')}\n\nReturn {"topics":[{"title":"…","subtopics":["…"]}]} with 5–10 topics, each with 0–5 subtopics.`,
  });
  const topics = Array.isArray(out?.topics) ? out.topics : [];
  const flat = [];
  for (const t of topics) {
    const title = str(t?.title);
    if (title) flat.push({ title, level: 0 });
    for (const s of Array.isArray(t?.subtopics) ? t.subtopics : []) if (str(s)) flat.push({ title: str(s), level: 1, parent: title });
  }
  // dedupe by title
  const seen = new Set();
  return flat.filter((t) => !seen.has(t.title.toLowerCase()) && seen.add(t.title.toLowerCase()));
}

/** Process 3 — [model select] : outline + candidate_topics + suggestion_request → suggested_topics (≤10, ⊆ candidates). */
export async function selectSuggestedTopics({ outlineText, candidates, request }) {
  const list = candidates.map((c, i) => `${i}. ${c.title}${c.parent ? `  (subtopic of: ${c.parent})` : ''}`).join('\n');
  const where = request.parentPath?.length
    ? `as a child of "${request.parentPath.join(' > ')}"`
    : 'as a top-level topic';
  const out = await callModel({
    system: `You recommend outline topics for a presentation. You may ONLY choose from the numbered candidate list; never invent new topics. Prefer candidates that fit the requested position, follow logically from the neighbouring items, and are not already covered in the outline. ${JSON_ONLY}`,
    prompt: `Current outline:\n${outlineText || '(empty)'}\n\nThe user asks for suggestions to insert ${where}, at position ${request.position} (level ${request.level}).\nSiblings before: ${JSON.stringify(request.before || [])}\nSiblings after: ${JSON.stringify(request.after || [])}\n\nCandidates:\n${list}\n\nReturn {"choices":[<candidate numbers, most relevant first>]} with at most 10 numbers.`,
  });
  // Enforce the representation: a selection out of candidate_topics, at most ten, no duplicates.
  const idx = (Array.isArray(out?.choices) ? out.choices : []).map(Number)
    .filter((i) => Number.isInteger(i) && i >= 0 && i < candidates.length);
  return [...new Set(idx)].slice(0, 10).map((i) => candidates[i].title);
}

/** Process 4 — [model match] : outline_units + notebook_cells → cell_matches + relevance_scores. */
export async function matchCells({ units, cells }) {
  const out = await callModel({
    system: `You retrieve notebook cells relevant to each item of a presentation outline. For each outline item, consider its own title and its parent context, and list the cells whose content would belong on that item's slide, with a relevance score between 0 and 1. Only include cells with real relevance (score ≥ 0.3); an item may have no cells. ${JSON_ONLY}`,
    prompt: `Notebook:\n\n${cells.map((c) => cellToPrompt(c, 900)).join('\n\n')}\n\nOutline items:\n${units.map((u) => `- id=${u.id}: "${u.title}"${u.path.length ? ` (under: ${u.path.join(' > ')})` : ''}`).join('\n')}\n\nReturn {"matches":[{"id":"<item id>","cells":[{"index":<cell index>,"score":<0..1>}]}]} with one entry per item.`,
  });
  const valid = new Set(cells.map((c) => c.index));
  const byId = new Map((Array.isArray(out?.matches) ? out.matches : []).map((m) => [String(m.id), m.cells]));
  return units.map((u) => {
    const raw = Array.isArray(byId.get(u.id)) ? byId.get(u.id) : [];
    const seen = new Set();
    const cellsOut = raw
      .map((c) => ({ index: Number(c?.index), score: Math.max(0, Math.min(1, Number(c?.score) || 0)) }))
      .filter((c) => valid.has(c.index) && !seen.has(c.index) && seen.add(c.index))
      .sort((a, b) => b.score - a.score)
      .slice(0, 6);
    return { unitId: u.id, cells: cellsOut };
  });
}

/** Processes 4, 5, 8 — [model translate]~ : matched/selected cells (+ item title) → bullet_points. */
export async function cellsToBullets({ items, cells, options = {} }) {
  const maxBullets = Math.max(1, Math.min(8, Number(options.maxBullets) || 4));
  const audience = str(options.audience) || 'a general technical audience';
  const byIndex = new Map(cells.map((c) => [c.index, c]));
  const blocks = items.map((it) => {
    const content = it.cells.map((i) => byIndex.get(i)).filter(Boolean).map((c) => cellToPrompt(c, 1500)).join('\n\n');
    return `## Item id=${it.id}${it.title ? `: "${it.title}"` : ' (no title yet)'}${it.path?.length ? ` (under: ${it.path.join(' > ')})` : ''}\n${content || '(no cells linked — write bullets only from the title and context, or return an empty list)'}`;
  }).join('\n\n');
  const out = await callModel({
    system: `You turn the contents of Jupyter notebook cells into presentation slide bullet points for ${audience}. Each bullet is a concise statement (max ~15 words) describing what was done or found, using concrete numbers from outputs when available. Do not describe code syntax; describe the analysis and what charts or tables show. Never mention missing information, the notebook, or cells — write only content that belongs on the slide. Write at most ${maxBullets} bullets per item. ${JSON_ONLY}`,
    prompt: `${blocks}\n\nReturn {"items":[{"id":"<item id>","bullets":["…"]}]} with one entry per item.`,
  });
  const byId = new Map((Array.isArray(out?.items) ? out.items : []).map((r) => [String(r.id), r.bullets]));
  return items.map((it) => ({
    id: it.id,
    bullets: (Array.isArray(byId.get(it.id)) ? byId.get(it.id) : []).map(str).filter(Boolean).slice(0, maxBullets),
  }));
}
