// One function per model transformation in design.json. Each prompt is built only from the
// representations in the state that precedes the step. Outputs are validated before returning.
import { callModel } from './llm.js';

export const MOVES = ['introduction', 'background', 'argument', 'evidence', 'counterpoint', 'transition', 'conclusion'];
export const GENRES = ['academic', 'journalistic', 'narrative', 'technical', 'persuasive', 'personal'];

const JSON_ONLY = 'Respond with a single JSON object and nothing else. No markdown fences, no commentary.';

// ---------- validation helpers
const str = (v, name) => {
  if (typeof v !== 'string' || !v.trim()) throw new Error(`Invalid input: ${name} must be non-empty text`);
  return v.trim();
};
const strList = (v, name, { min = 1 } = {}) => {
  if (!Array.isArray(v)) throw new Error(`Invalid input: ${name} must be a list`);
  const out = v.filter(x => typeof x === 'string' && x.trim()).map(x => x.trim());
  if (out.length < min) throw new Error(`Invalid input: ${name} needs at least ${min} item(s)`);
  return out;
};
const graph = (g) => {
  if (!g || !Array.isArray(g.nodes) || !Array.isArray(g.edges)) throw new Error('Invalid input: r1 must be a graph {nodes, edges}');
  if (!g.nodes.length) throw new Error('Invalid input: the concept map (r1) has no nodes');
  return g;
};
const outItems = (res, { exact, min = 1, max = 12 } = {}) => {
  const items = Array.isArray(res?.items) ? res.items.filter(x => typeof x === 'string' && x.trim()).map(x => x.trim()) : [];
  if (exact != null && items.length !== exact) throw new Error(`Model returned ${items.length} items, expected ${exact}`);
  if (items.length < min) throw new Error('Model returned no items');
  return items.slice(0, Math.max(max, exact || 0));
};
const outText = (res, key = 'text') => {
  const t = res?.[key];
  if (typeof t !== 'string' || !t.trim()) throw new Error(`Model output missing "${key}"`);
  return t.trim();
};
const outLabel = (res, allowed) => {
  const l = String(res?.label || '').trim().toLowerCase();
  if (!allowed.includes(l)) throw new Error(`Model label "${l}" is not one of: ${allowed.join(', ')}`);
  return l;
};

const numbered = (xs) => xs.map((x, i) => `${i + 1}. ${x}`).join('\n');
export function graphToText(g) {
  const name = Object.fromEntries(g.nodes.map(n => [n.id, n.label]));
  const nodes = g.nodes.map(n => `- ${n.label}`).join('\n');
  const edges = g.edges.filter(e => name[e.source] && name[e.target])
    .map(e => `- ${name[e.source]} --${e.label || 'relates to'}--> ${name[e.target]}`).join('\n');
  return `Concepts:\n${nodes}\nRelations:\n${edges || '(none)'}`;
}

// Retry once on invalid output (generative outputs are validated, not trusted).
async function run(fn) {
  try { return await fn(); } catch (e) {
    if (/^Invalid input/.test(e.message)) throw e;
    return await fn();
  }
}

// ======================= P1–P4: Map → Article
// P1 [model extract] r1 + r2 -> r3*
export async function extractKeyPoints({ r1, r2 }) {
  graph(r1); str(r2, 'r2');
  return run(async () => outItems(await callModel({
    system: 'You extract key points from source documents. ' + JSON_ONLY,
    prompt: `STEP: extractKeyPoints
Concept map:
${graphToText(r1)}

Source document:
"""${r2}"""

Extract the key points from the document that are relevant to the concepts and relations in the concept map. Each key point is one self-contained sentence stated in the document (do not invent facts). Return 3-8 points ordered to follow the map.
Return {"items": ["...", "..."]}`,
  }), { max: 8 }));
}

// P1 [model generate]~ r1 + r3* -> r4*
export async function generatePassages({ r1, r3 }) {
  graph(r1); const pts = strList(r3, 'r3');
  return run(async () => outItems(await callModel({
    system: 'You write clear expository prose. ' + JSON_ONLY,
    prompt: `STEP: generatePassages
Concept map:
${graphToText(r1)}

Key points:
${numbered(pts)}

Write one short paragraph (2-4 sentences) for each key point, in the same order, explaining it and connecting it to the related concepts in the map. Do not mention the map itself.
Return {"items": [one string per key point]} with exactly ${pts.length} items.`,
  }), { exact: pts.length }));
}

// P1/P2/P3 [model compose]~ r1 + r3* + passages* -> article
export async function composeArticle({ r1, r3, passages }) {
  graph(r1); const pts = strList(r3, 'r3'); const ps = strList(passages, 'passages');
  return run(async () => outText(await callModel({
    system: 'You are an editor who assembles paragraphs into a coherent article. ' + JSON_ONLY,
    prompt: `STEP: composeArticle
Concept map (use it to order and connect the material):
${graphToText(r1)}

Key points:
${numbered(pts)}

Paragraphs:
${numbered(ps)}

Compose these paragraphs into one coherent article. Keep the content and wording of the paragraphs as much as possible; add a title line, short transitions, and a one-sentence conclusion. Use plain text with blank lines between paragraphs.
Return {"text": "..."}`,
  })));
}

// P3 [model generate]~ r1 + r3* + r6 -> r7*
export async function generateAltPassages({ r1, r3, r6 }) {
  graph(r1); const pts = strList(r3, 'r3'); const brief = str(r6, 'r6');
  return run(async () => outItems(await callModel({
    system: 'You write prose that follows a writing brief exactly. ' + JSON_ONLY,
    prompt: `STEP: generateAltPassages
Writing brief:
"""${brief}"""

Concept map:
${graphToText(r1)}

Key points:
${numbered(pts)}

Write one paragraph for each key point, in order, following the writing brief.
Return {"items": [one string per key point]} with exactly ${pts.length} items.`,
  }), { exact: pts.length }));
}

// ======================= P5: Outline & Translate
// [model generate]~ r9 -> r10*
export async function generateOutline({ r9 }) {
  const topic = str(r9, 'r9');
  return run(async () => outItems(await callModel({
    system: 'You plan documents. ' + JSON_ONLY,
    prompt: `STEP: generateOutline
Request:
"""${topic}"""

Propose an outline of 3-6 section headings for a short document that fulfils the request.
Return {"items": ["heading", ...]}`,
  }), { max: 6 }));
}

// [model generate]~ r9 + r10* -> r11*
export async function generateSections({ r9, r10 }) {
  const topic = str(r9, 'r9'); const heads = strList(r10, 'r10');
  return run(async () => outItems(await callModel({
    system: 'You write concise document sections. ' + JSON_ONLY,
    prompt: `STEP: generateSections
Request:
"""${topic}"""

Section headings:
${numbered(heads)}

Write the body of each section (one paragraph of 3-5 sentences), in order.
Return {"items": [one string per heading]} with exactly ${heads.length} items.`,
  }), { exact: heads.length }));
}

// [model translate]~ r11* -> r12*   (target language is an interface setting)
export async function translatePassages({ r11, targetLanguage = 'Spanish' }) {
  const ps = strList(r11, 'r11'); const lang = str(targetLanguage, 'targetLanguage');
  return run(async () => outItems(await callModel({
    system: 'You are a professional translator. ' + JSON_ONLY,
    prompt: `STEP: translatePassages
Translate each passage into ${lang}. Preserve meaning, tone and order.

Passages:
${numbered(ps)}

Return {"items": [one translation per passage]} with exactly ${ps.length} items.`,
  }), { exact: ps.length }));
}

// ======================= P6: Brainstorm
// [model generate]~ r13 -> r14*
export async function generateIdeas({ r13 }) {
  const problem = str(r13, 'r13');
  return run(async () => outItems(await callModel({
    system: 'You are a creative brainstorming partner. ' + JSON_ONLY,
    prompt: `STEP: generateIdeas
Problem:
"""${problem}"""

Generate 5-8 distinct ideas that address the problem. Each idea is one short sentence.
Return {"items": ["...", ...]}`,
  }), { max: 8 }));
}

// [model generate]~ r14* -> r15*   (built from the ideas only; r13 is not in the preceding state)
export async function developIdeas({ r14 }) {
  const ideas = strList(r14, 'r14');
  return run(async () => outItems(await callModel({
    system: 'You develop rough ideas into concrete proposals. ' + JSON_ONLY,
    prompt: `STEP: developIdeas
Ideas:
${numbered(ideas)}

Develop each idea into a short pitch (3-4 sentences): what it is, how it would work, and a first step to try it.
Return {"items": [one pitch per idea]} with exactly ${ideas.length} items.`,
  }), { exact: ideas.length }));
}

// ======================= P7: Code Check
// [model translate] r16 + r17* -> r18
export async function explainCode({ r16, r17 }) {
  const code = str(r16, 'r16'); const reqs = strList(r17, 'r17');
  return run(async () => outText(await callModel({
    system: 'You explain code precisely in plain language. Describe only what the code actually does. ' + JSON_ONLY,
    prompt: `STEP: explainCode
Requirements the code is meant to satisfy (for context about what to describe):
${numbered(reqs)}

Code:
\`\`\`
${code}
\`\`\`

Explain in plain language, step by step, what this code actually does, including behaviour relevant to the requirements and edge cases it does or does not handle.
Return {"text": "..."}`,
  })));
}

// [model extract] r16 + r18 + r17* -> r19*
export async function extractUnmet({ r16, r18, r17 }) {
  const code = str(r16, 'r16'); const expl = str(r18, 'r18'); const reqs = strList(r17, 'r17');
  return run(async () => {
    const res = await callModel({
      system: 'You check code against requirements. ' + JSON_ONLY,
      prompt: `STEP: extractUnmet
Requirements:
${numbered(reqs)}

Code:
\`\`\`
${code}
\`\`\`

Explanation of what the code does:
"""${expl}"""

List the requirements that the code does NOT fully satisfy, each rewritten as a concrete fix instruction (imperative sentence). If all requirements are met, return an empty list.
Return {"items": ["...", ...]}`,
    });
    if (!Array.isArray(res?.items)) throw new Error('Model output missing "items"');
    return res.items.filter(x => typeof x === 'string' && x.trim()).map(x => x.trim());
  });
}

// [model evaluate]~ r16 + r18 + r19* -> r20
export async function critiqueCode({ r16, r18, r19 }) {
  const code = str(r16, 'r16'); const expl = str(r18, 'r18');
  const fixes = Array.isArray(r19) ? r19.filter(Boolean) : [];
  return run(async () => outText(await callModel({
    system: 'You are a meticulous code reviewer. ' + JSON_ONLY,
    prompt: `STEP: critiqueCode
Code:
\`\`\`
${code}
\`\`\`

Explanation:
"""${expl}"""

Unmet requirements / fix instructions:
${fixes.length ? numbered(fixes) : '(none identified)'}

Write a review of the code: for each fix instruction, say where and why the code falls short and what change is needed. Also note any bugs you see. Be specific and concise.
Return {"text": "..."}`,
  })));
}

// [model modify]~ r16 + r20 -> r16_2
export async function reviseCode({ r16, r20 }) {
  const code = str(r16, 'r16'); const review = str(r20, 'r20');
  return run(async () => {
    const out = outText(await callModel({
      system: 'You revise code according to a review. ' + JSON_ONLY,
      prompt: `STEP: reviseCode
Code:
\`\`\`
${code}
\`\`\`

Review:
"""${review}"""

Revise the code to address the review. Keep the same language and keep unrelated code unchanged.
Return {"code": "<the full revised code>"}`,
    }), 'code');
    return out.replace(/^```\w*\n?|```$/g, '');
  });
}

// ======================= P8/P9: Editor
// P8 [model assign] r21 -> r22 ∈ MOVES
export async function classifyMove({ r21 }) {
  const text = str(r21, 'r21');
  return run(async () => outLabel(await callModel({
    system: 'You classify the rhetorical move of text. ' + JSON_ONLY,
    prompt: `STEP: classifyMove
Text:
"""${text}"""

Which rhetorical move does the LAST paragraph of the text perform? Choose exactly one of: ${MOVES.join(', ')}.
Return {"label": "<one of the options>"}`,
  }), MOVES));
}

// P8 [model expand]~ r21 + r22 -> r23*
export async function suggestContinuations({ r21, r22 }) {
  const text = str(r21, 'r21'); const move = outLabel({ label: r22 }, MOVES);
  return run(async () => outItems(await callModel({
    system: 'You are a writing assistant who proposes how a text could continue. ' + JSON_ONLY,
    prompt: `STEP: suggestContinuations
Text so far:
"""${text}"""

The last paragraph is a(n) "${move}". Propose 3 different continuations (each 1-3 sentences) that would naturally follow that move, matching the author's voice. Make them meaningfully different from each other.
Return {"items": ["...", "...", "..."]}`,
  }), { min: 2, max: 5 }));
}

// P9 [model assign] r21 -> r25 ∈ GENRES
export async function classifyGenre({ r21 }) {
  const text = str(r21, 'r21');
  return run(async () => outLabel(await callModel({
    system: 'You classify the genre of text. ' + JSON_ONLY,
    prompt: `STEP: classifyGenre
Text:
"""${text}"""

Which genre best describes this text? Choose exactly one of: ${GENRES.join(', ')}.
Return {"label": "<one of the options>"}`,
  }), GENRES));
}

// P9 [model generate]~ r21 + r25 -> r26*
export async function suggestTitles({ r21, r25 }) {
  const text = str(r21, 'r21'); const genre = outLabel({ label: r25 }, GENRES);
  return run(async () => outItems(await callModel({
    system: 'You write titles. ' + JSON_ONLY,
    prompt: `STEP: suggestTitles
Text:
"""${text}"""

Genre: ${genre}
Propose 5 distinct titles suited to this ${genre} text.
Return {"items": ["...", ...]}`,
  }), { min: 2, max: 6 }));
}

export const STEPS = {
  extractKeyPoints, generatePassages, composeArticle, generateAltPassages,
  generateOutline, generateSections, translatePassages,
  generateIdeas, developIdeas,
  explainCode, extractUnmet, critiqueCode, reviseCode,
  classifyMove, suggestContinuations, classifyGenre, suggestTitles,
};
