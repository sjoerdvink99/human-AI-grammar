// Annotation parser and editor (the "tool" actor for extract / evaluate / modify steps).
//
// Inline annotation syntax produced by the model (see prompts.js ANNOTATION_RULES):
//   entity        [display text ($N3)]
//   relationship  [display text ($R, $N1, $N2, $H)]   ($H = high saliency, $L = low)

/**
 * @typedef {{kind:'entity', id:number, text:string, para:number, start:number, end:number, rawStart:number, rawEnd:number}} Entity
 * @typedef {{kind:'relationship', key:string, text:string, source:number, target:number, saliency:'H'|'L', para:number, start:number, end:number, rawStart:number, rawEnd:number}} Relationship
 * @typedef {{text:string, entities:Entity[], relationships:Relationship[], sentences:{start:number,end:number}[]}} ParsedParagraph
 */

const TAG_RE = /\[([^\[\]]+?)\s*\((\s*\$[^()]*)\)\]/g;

/** Normalise a relationship label for use in keys. */
const norm = (s) => s.toLowerCase().replace(/\s+/g, ' ').trim();

/** Key shared by an edge and the text spans that realise it. */
export function relKey(source, target, text) {
  return `${source}>${target}>${norm(text)}`;
}

/**
 * Parse the inner part of a tag, e.g. "$R, $N1, $N2, $H" or "$N4".
 * @returns {{kind:'entity', id:number} | {kind:'relationship', source:number, target:number, saliency:'H'|'L'} | null}
 */
function parseTagBody(body) {
  const parts = body.split(',').map((p) => p.trim().toUpperCase()).filter(Boolean);
  const nid = (p) => { const m = /^\$N(\d+)$/.exec(p); return m ? Number(m[1]) : null; };
  if (parts.length === 1 && nid(parts[0]) !== null) return { kind: 'entity', id: /** @type {number} */ (nid(parts[0])) };
  if (parts[0] === '$R' && parts.length >= 3) {
    const s = nid(parts[1]); const t = nid(parts[2]);
    if (s === null || t === null) return null;
    const sal = parts[3] === '$L' ? 'L' : 'H';
    return { kind: 'relationship', source: s, target: t, saliency: sal };
  }
  return null;
}

/**
 * Sentence boundaries in a string, ignoring punctuation inside [...] tags.
 * @param {string} s
 * @returns {{start:number,end:number}[]}
 */
export function sentenceRanges(s) {
  const out = [];
  let depth = 0; let start = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '[') depth++;
    else if (c === ']') depth = Math.max(0, depth - 1);
    else if (depth === 0 && /[.!?]/.test(c) && (i + 1 === s.length || /\s/.test(s[i + 1]))) {
      // absorb closing quotes/brackets
      let e = i + 1;
      while (e < s.length && /["')]/.test(s[e])) e++;
      out.push({ start, end: e });
      while (e < s.length && /\s/.test(s[e])) e++;
      start = e; i = e - 1;
    }
  }
  if (start < s.length && s.slice(start).trim()) out.push({ start, end: s.length });
  // trim leading whitespace in ranges
  return out.map((r) => { let a = r.start; while (a < r.end && /\s/.test(s[a])) a++; return { start: a, end: r.end }; });
}

/** @param {string} annotated */
export function splitSentences(annotated) {
  return sentenceRanges(annotated).map((r) => annotated.slice(r.start, r.end));
}

/**
 * [tool extract] annotated paragraph -> plain paragraph + entities + relationships.
 * @param {string} annotated
 * @param {number} [para]
 * @returns {ParsedParagraph}
 */
export function parseParagraph(annotated, para = 0) {
  /** @type {Entity[]} */ const entities = [];
  /** @type {Relationship[]} */ const relationships = [];
  let text = ''; let last = 0;
  TAG_RE.lastIndex = 0;
  let m;
  while ((m = TAG_RE.exec(annotated))) {
    const body = parseTagBody(m[2]);
    text += annotated.slice(last, m.index);
    const shown = m[1].trim();
    const start = text.length;
    text += body ? shown : m[0];
    const end = text.length;
    if (body?.kind === 'entity') {
      entities.push({ kind: 'entity', id: body.id, text: shown, para, start, end, rawStart: m.index, rawEnd: m.index + m[0].length });
    } else if (body?.kind === 'relationship') {
      relationships.push({ kind: 'relationship', key: relKey(body.source, body.target, shown), text: shown, source: body.source, target: body.target, saliency: body.saliency, para, start, end, rawStart: m.index, rawEnd: m.index + m[0].length });
    }
    last = m.index + m[0].length;
  }
  text += annotated.slice(last);
  return { text, entities, relationships, sentences: sentenceRanges(text) };
}

/** [tool extract] stripped text only. */
export const stripAnnotations = (annotated) => parseParagraph(annotated).text;

/**
 * Split a model response into paragraphs (blank-line separated).
 * @param {string} response
 */
export function splitParagraphs(response) {
  return response.replace(/\r/g, '').split(/\n\s*\n/).map((p) => p.replace(/\s*\n\s*/g, ' ').trim())
    .filter((p) => p && !/^#+\s*$/.test(p));
}

/** Highest entity id used anywhere. */
export function maxEntityId(annotatedParagraphs) {
  let max = 0;
  for (const p of annotatedParagraphs) for (const e of parseParagraph(p).entities) max = Math.max(max, e.id);
  for (const p of annotatedParagraphs) for (const r of parseParagraph(p).relationships) max = Math.max(max, r.source, r.target);
  return max;
}

/**
 * [tool evaluate] orphan entities and relationships pointing to entities that do not exist in the paragraph.
 * @param {string} annotated
 * @returns {{type:'orphan_entity'|'dangling_relationship', sentenceIndex:number, detail:string}[]}
 */
export function findAnnotationErrors(annotated) {
  const sentences = sentenceRanges(annotated);
  const sentenceOf = (rawPos) => Math.max(0, sentences.findIndex((r) => rawPos >= r.start && rawPos < r.end));
  const parsed = parseParagraph(annotated);
  const ids = new Set(parsed.entities.map((e) => e.id));
  const related = new Set();
  const errors = [];
  for (const r of parsed.relationships) {
    const missing = [r.source, r.target].filter((id) => !ids.has(id));
    if (missing.length) {
      errors.push({ type: /** @type {const} */ ('dangling_relationship'), sentenceIndex: sentenceOf(r.rawStart),
        detail: `Relationship "${r.text}" ($R, $N${r.source}, $N${r.target}) refers to ${missing.map((i) => '$N' + i).join(' and ')}, which is not annotated as an entity in this paragraph.` });
    }
    related.add(r.source); related.add(r.target);
  }
  const seen = new Set();
  for (const e of parsed.entities) {
    if (related.has(e.id) || seen.has(e.id)) continue;
    seen.add(e.id);
    errors.push({ type: /** @type {const} */ ('orphan_entity'), sentenceIndex: sentenceOf(e.rawStart),
      detail: `Entity "${e.text}" ($N${e.id}) is not connected by any relationship.` });
  }
  return errors;
}

/**
 * [tool modify] replace sentences of an annotated paragraph by index.
 * @param {string} annotated
 * @param {{index:number, sentence:string}[]} replacements
 */
export function replaceSentences(annotated, replacements) {
  const sents = splitSentences(annotated);
  for (const r of replacements) {
    if (Number.isInteger(r.index) && r.index >= 0 && r.index < sents.length && typeof r.sentence === 'string' && r.sentence.trim()) {
      sents[r.index] = r.sentence.trim();
    }
  }
  return sents.join(' ');
}

/** [tool compose] append generated sentences to a paragraph. */
export function appendToParagraph(annotated, addition) {
  const add = splitParagraphs(addition).join(' ');
  return add ? `${annotated.trimEnd()} ${add}` : annotated;
}

/**
 * Rewrite tags. `fn` returns a replacement string for a tag, or undefined to keep it.
 * @param {string} annotated
 * @param {(tag: {shown:string, body: ReturnType<typeof parseTagBody>, raw:string}) => string|undefined} fn
 */
function rewriteTags(annotated, fn) {
  return annotated.replace(TAG_RE, (raw, shown, body) => {
    const r = fn({ shown: shown.trim(), body: parseTagBody(body), raw });
    return r === undefined ? raw : r;
  });
}

const entityTag = (shown, id) => `[${shown} ($N${id})]`;
const relTag = (shown, s, t, sal) => `[${shown} ($R, $N${s}, $N${t}, $${sal})]`;

/** [tool modify] Trim: remove an entity, its relationships and their inline annotations. */
export function trimEntity(annotated, id) {
  return rewriteTags(annotated, ({ shown, body }) => {
    if (body?.kind === 'entity' && body.id === id) return shown;
    if (body?.kind === 'relationship' && (body.source === id || body.target === id)) return shown;
    return undefined;
  });
}

/** [tool modify] Merge co-referenced entities: every $N{source} becomes $N{target}. */
export function mergeEntities(annotated, source, target) {
  return rewriteTags(annotated, ({ shown, body }) => {
    if (body?.kind === 'entity' && body.id === source) return entityTag(shown, target);
    if (body?.kind === 'relationship') {
      const s = body.source === source ? target : body.source;
      const t = body.target === source ? target : body.target;
      if (s === t) return shown; // a relationship of an entity with itself is dropped
      if (s !== body.source || t !== body.target) return relTag(shown, s, t, body.saliency);
    }
    return undefined;
  });
}

/**
 * Validate a generated summary: keep only entities already in the paragraph and only
 * high-saliency relationships between them (constraint enforced where summaries are produced).
 * @param {string} summary
 * @param {Set<number>} allowedIds
 */
export function sanitizeSummary(summary, allowedIds) {
  const firstPara = splitParagraphs(summary)[0] ?? '';
  return rewriteTags(firstPara, ({ shown, body }) => {
    if (!body) return shown;
    if (body.kind === 'entity') return allowedIds.has(body.id) ? undefined : shown;
    if (body.saliency !== 'H' || !allowedIds.has(body.source) || !allowedIds.has(body.target)) return shown;
    return undefined;
  });
}

/**
 * Tokenise a parsed paragraph into display segments for rendering.
 * @param {ParsedParagraph} parsed
 * @returns {{sentence:number, segments:{text:string, entity?:Entity, relationship?:Relationship}[]}[]}
 */
export function segmentParagraph(parsed) {
  const tags = [...parsed.entities, ...parsed.relationships].sort((a, b) => a.start - b.start);
  return parsed.sentences.map((s, si) => {
    const segs = []; let pos = s.start;
    for (const t of tags) {
      if (t.start < s.start || t.start >= s.end) continue;
      if (t.start > pos) segs.push({ text: parsed.text.slice(pos, t.start) });
      segs.push(t.kind === 'entity' ? { text: t.text, entity: t } : { text: t.text, relationship: t });
      pos = t.end;
    }
    if (pos < s.end) segs.push({ text: parsed.text.slice(pos, s.end) });
    return { sentence: si, segments: segs };
  });
}
