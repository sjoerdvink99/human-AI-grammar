// @ts-check
// Deterministic tools of System X (every [tool ...] step that works on annotations,
// diagrams, and outlines). Pure functions, shared by the browser and the tests.
//
// Annotation format inside annotated_paragraphs:
//   entity:        [[surface text|e1]]
//   relationship:  [[relational phrase|e1->e2|high]]   (saliency: high | low)

/**
 * @typedef {{id:string, text:string, p:number, start:number, end:number}} Entity
 * @typedef {{id:string, text:string, source:string, target:string, saliency:'high'|'low', p:number, start:number, end:number}} Relationship
 * @typedef {{type:'text'|'entity'|'relationship'|'malformed', text:string, raw:string, start:number, end:number, id?:string, source?:string, target?:string, saliency?:string}} Segment
 * @typedef {{id:string, label:string}} DiagramNode
 * @typedef {{id:string, label:string, source:string, target:string, saliency:string}} DiagramEdge
 * @typedef {{p:number, nodes:DiagramNode[], edges:DiagramEdge[]}} Diagram
 * @typedef {{annotatedParagraphs:string[], paragraphs:string[], entities:Entity[], relationships:Relationship[], segments:Segment[][]}} Extracted
 */

const TAG_RE = /\[\[([^\[\]|]*)\|([^\[\]]*)\]\]/g;
const ENTITY_REF_RE = /^\s*(e\d+)\s*$/i;
const REL_REF_RE = /^\s*(e\d+)\s*->\s*(e\d+)\s*(?:\|\s*(high|low)\s*)?$/i;

/** Remove markdown code fences and surrounding whitespace from model output. */
export function stripFences(text) {
  let t = String(text ?? '').trim();
  const m = t.match(/^```[a-zA-Z]*\n([\s\S]*?)\n?```$/);
  if (m) t = m[1].trim();
  return t;
}

/** Split model text into paragraphs (blank-line separated). */
export function splitParagraphs(text) {
  return stripFences(text)
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s*\n\s*/g, ' ').trim())
    .filter((p) => p.length > 0);
}

/**
 * Parse one annotated paragraph into segments with offsets into its plain text.
 * @param {string} annotated
 * @returns {{plain:string, segments:Segment[]}}
 */
export function parseParagraph(annotated) {
  /** @type {Segment[]} */
  const segments = [];
  let plain = '';
  let last = 0;
  TAG_RE.lastIndex = 0;
  let m;
  const pushText = (raw) => {
    if (!raw) return;
    segments.push({ type: 'text', text: raw, raw, start: plain.length, end: plain.length + raw.length });
    plain += raw;
  };
  while ((m = TAG_RE.exec(annotated))) {
    pushText(annotated.slice(last, m.index));
    const text = m[1];
    const ref = m[2];
    const start = plain.length;
    plain += text;
    const end = plain.length;
    const e = ref.match(ENTITY_REF_RE);
    const r = ref.match(REL_REF_RE);
    if (e) {
      segments.push({ type: 'entity', text, raw: m[0], start, end, id: e[1].toLowerCase() });
    } else if (r) {
      segments.push({
        type: 'relationship', text, raw: m[0], start, end,
        source: r[1].toLowerCase(), target: r[2].toLowerCase(),
        saliency: r[3] ? r[3].toLowerCase() : undefined,
      });
    } else {
      segments.push({ type: 'malformed', text, raw: m[0], start, end });
    }
    last = m.index + m[0].length;
  }
  pushText(annotated.slice(last));
  return { plain, segments };
}

/**
 * [tool extract]: annotated_paragraphs -> paragraphs + entities + relationships
 * @param {string[]} annotatedParagraphs
 * @returns {Extracted}
 */
export function extract(annotatedParagraphs) {
  /** @type {Entity[]} */ const entities = [];
  /** @type {Relationship[]} */ const relationships = [];
  const paragraphs = [];
  const segments = [];
  let r = 0;
  annotatedParagraphs.forEach((ap, p) => {
    const parsed = parseParagraph(ap);
    paragraphs.push(parsed.plain.replace(/\[\[|\]\]/g, ''));
    segments.push(parsed.segments);
    for (const s of parsed.segments) {
      if (s.type === 'entity') entities.push({ id: /** @type {string} */ (s.id), text: s.text, p, start: s.start, end: s.end });
      if (s.type === 'relationship') {
        r += 1;
        relationships.push({
          id: `r${r}`, text: s.text, source: /** @type {string} */ (s.source), target: /** @type {string} */ (s.target),
          saliency: s.saliency === 'high' ? 'high' : 'low', p, start: s.start, end: s.end,
        });
      }
    }
  });
  return { annotatedParagraphs: [...annotatedParagraphs], paragraphs, entities, relationships, segments };
}

/** Split annotated text into sentences without breaking inside [[...]] tags. */
export function splitSentences(annotated) {
  const out = [];
  let depth = 0;
  let cur = '';
  for (let i = 0; i < annotated.length; i++) {
    const two = annotated.slice(i, i + 2);
    if (two === '[[') { depth++; cur += two; i++; continue; }
    if (two === ']]') { depth = Math.max(0, depth - 1); cur += two; i++; continue; }
    const ch = annotated[i];
    cur += ch;
    if (depth === 0 && /[.!?]/.test(ch) && /\s/.test(annotated[i + 1] ?? ' ')) {
      // include closing quotes/parens
      while (/["')\]]/.test(annotated[i + 1] ?? '') && annotated.slice(i + 1, i + 3) !== ']]') { cur += annotated[++i]; }
      out.push(cur.trim());
      cur = '';
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/**
 * [tool evaluate]: find annotation errors, one record per faulty sentence.
 * @param {string[]} annotatedParagraphs
 * @returns {{p:number, sentence:string, problems:string[]}[]}
 */
export function evaluateAnnotations(annotatedParagraphs) {
  const ex = extract(annotatedParagraphs);
  const defined = new Set(ex.entities.map((e) => e.id));
  const errors = [];
  annotatedParagraphs.forEach((ap, p) => {
    for (const sentence of splitSentences(ap)) {
      const problems = [];
      const { segments } = parseParagraph(sentence);
      for (const s of segments) {
        if (s.type === 'malformed') problems.push(`Malformed annotation "${s.raw}": the part after "|" must be an entity id like e3 or a relationship like e1->e2|high.`);
        if (s.type === 'entity' && !s.text.trim()) problems.push(`Entity ${s.id} has empty text.`);
        if (s.type === 'relationship') {
          if (!s.saliency) problems.push(`Relationship "${s.raw}" is missing its saliency (|high or |low).`);
          if (s.source === s.target) problems.push(`Relationship "${s.raw}" connects ${s.source} to itself.`);
          for (const id of [s.source, s.target]) {
            if (!defined.has(/** @type {string} */ (id))) problems.push(`Relationship "${s.raw}" refers to ${id}, which is never annotated as an entity.`);
          }
        }
        if (s.type === 'text' && /\[\[|\]\]/.test(s.text)) problems.push('Unbalanced annotation brackets "[[" or "]]".');
      }
      if (problems.length) errors.push({ p, sentence, problems: [...new Set(problems)] });
    }
  });
  return errors;
}

/**
 * [tool modify] (process 2): put corrected sentences back into the paragraphs.
 * @param {string[]} annotatedParagraphs
 * @param {{p:number, sentence:string, corrected:string}[]} corrections
 */
export function applyCorrections(annotatedParagraphs, corrections) {
  const out = [...annotatedParagraphs];
  for (const c of corrections) {
    if (!c.corrected || out[c.p] == null) continue;
    const idx = out[c.p].indexOf(c.sentence);
    if (idx >= 0) out[c.p] = out[c.p].slice(0, idx) + c.corrected.trim() + out[c.p].slice(idx + c.sentence.length);
  }
  return out;
}

/** Label for an entity id: first mention in paragraph p, else first mention anywhere. */
function entityLabel(ex, id, p) {
  const inP = ex.entities.find((e) => e.id === id && e.p === p);
  const any = inP ?? ex.entities.find((e) => e.id === id);
  return any ? any.text : id;
}

/**
 * [tool translate]: entities + relationships -> one diagram per paragraph.
 * @param {Extracted} ex
 * @param {{relationships?:Relationship[], onlyConnected?:boolean}} [opts]
 * @returns {Diagram[]}
 */
export function translateDiagrams(ex, opts = {}) {
  const rels = opts.relationships ?? ex.relationships;
  const defined = new Set(ex.entities.map((e) => e.id));
  return ex.paragraphs.map((_, p) => {
    /** @type {Map<string, DiagramNode>} */
    const nodes = new Map();
    const edges = [];
    if (!opts.onlyConnected) {
      for (const e of ex.entities) if (e.p === p && !nodes.has(e.id)) nodes.set(e.id, { id: e.id, label: entityLabel(ex, e.id, p) });
    }
    for (const r of rels) {
      if (r.p !== p || !defined.has(r.source) || !defined.has(r.target) || r.source === r.target) continue;
      for (const id of [r.source, r.target]) if (!nodes.has(id)) nodes.set(id, { id, label: entityLabel(ex, id, p) });
      edges.push({ id: r.id, label: r.text, source: r.source, target: r.target, saliency: r.saliency });
    }
    return { p, nodes: [...nodes.values()], edges };
  });
}

/**
 * [tool select] (process 10): keep relationships that pass the saliency filter.
 * @param {Relationship[]} relationships
 * @param {'all'|'salient'} filter
 */
export function filterBySaliency(relationships, filter) {
  return filter === 'salient' ? relationships.filter((r) => r.saliency === 'high') : relationships;
}

/**
 * [tool match] (process 8): graph element -> matching text spans + graph elements.
 * Element keys are 'n:<entityId>' and 'r:<relationshipId>'.
 * @param {Extracted} ex
 * @param {{kind:'node'|'edge', id:string}} sel
 */
export function matchGraphElement(ex, sel) {
  const spans = [];
  const elements = new Set();
  if (sel.kind === 'node') {
    elements.add(`n:${sel.id}`);
    for (const e of ex.entities) if (e.id === sel.id) spans.push({ p: e.p, start: e.start, end: e.end });
  } else {
    const r = ex.relationships.find((x) => x.id === sel.id);
    if (r) {
      elements.add(`r:${r.id}`).add(`n:${r.source}`).add(`n:${r.target}`);
      spans.push({ p: r.p, start: r.start, end: r.end });
      for (const e of ex.entities) if (e.p === r.p && (e.id === r.source || e.id === r.target)) spans.push({ p: e.p, start: e.start, end: e.end });
    }
  }
  return { spans, elements };
}

/**
 * [tool match] (process 9): text span -> overlapping graph elements + their spans.
 * A zero-width selection (a click) matches the annotation containing it.
 * @param {Extracted} ex
 * @param {{p:number, start:number, end:number}} sel
 */
export function matchTextSpan(ex, sel) {
  const hit = (a) => a.p === sel.p && (sel.start === sel.end ? a.start <= sel.start && sel.start < a.end : a.start < sel.end && sel.start < a.end);
  const spans = [];
  const elements = new Set();
  for (const e of ex.entities) if (hit(e)) { elements.add(`n:${e.id}`); spans.push({ p: e.p, start: e.start, end: e.end }); }
  for (const r of ex.relationships) {
    if (!hit(r)) continue;
    elements.add(`r:${r.id}`).add(`n:${r.source}`).add(`n:${r.target}`);
    spans.push({ p: r.p, start: r.start, end: r.end });
  }
  return { spans, elements };
}

/**
 * [tool extract] (process 13): leaves hanging only off `nodeId` in a diagram,
 * plus the text spans in that paragraph that mention them.
 * @param {Extracted} ex
 * @param {Diagram} diagram
 * @param {string} nodeId
 */
export function collapseLeaves(ex, diagram, nodeId) {
  const degree = new Map();
  for (const e of diagram.edges) {
    degree.set(e.source, (degree.get(e.source) ?? 0) + 1);
    degree.set(e.target, (degree.get(e.target) ?? 0) + 1);
  }
  const leaves = new Set();
  const edgeIds = new Set();
  for (const e of diagram.edges) {
    const other = e.source === nodeId ? e.target : e.target === nodeId ? e.source : null;
    if (other && other !== nodeId && degree.get(other) === 1) { leaves.add(other); edgeIds.add(e.id); }
  }
  const spans = [];
  for (const e of ex.entities) if (e.p === diagram.p && leaves.has(e.id)) spans.push({ p: e.p, start: e.start, end: e.end });
  for (const r of ex.relationships) if (edgeIds.has(r.id)) spans.push({ p: r.p, start: r.start, end: r.end });
  return { leaves, edgeIds, spans };
}

/** Apply a function to every annotation tag in all paragraphs. */
function rewriteTags(annotatedParagraphs, fn) {
  return annotatedParagraphs.map((ap) => ap.replace(TAG_RE, (raw, text, ref) => {
    const e = ref.match(ENTITY_REF_RE);
    const r = ref.match(REL_REF_RE);
    if (e) return fn({ kind: 'entity', raw, text, id: e[1].toLowerCase() });
    if (r) return fn({ kind: 'relationship', raw, text, source: r[1].toLowerCase(), target: r[2].toLowerCase(), saliency: (r[3] ?? 'low').toLowerCase() });
    return raw;
  }));
}

/**
 * [tool modify] (process 14): remove an entity (and its relationships) from the annotations.
 * The words stay in the text; only the markup goes.
 */
export function trimEntity(annotatedParagraphs, id) {
  return rewriteTags(annotatedParagraphs, (t) => {
    if (t.kind === 'entity' && t.id === id) return t.text;
    if (t.kind === 'relationship' && (t.source === id || t.target === id)) return t.text;
    return t.raw;
  });
}

/** [tool modify] (process 15): merge entity `source` into entity `target`. */
export function mergeEntities(annotatedParagraphs, source, target) {
  if (source === target) return [...annotatedParagraphs];
  return rewriteTags(annotatedParagraphs, (t) => {
    if (t.kind === 'entity') return t.id === source ? `[[${t.text}|${target}]]` : t.raw;
    const s = t.source === source ? target : t.source;
    const g = t.target === source ? target : t.target;
    if (s === g) return t.text;
    return `[[${t.text}|${s}->${g}|${t.saliency}]]`;
  });
}

/** Highest entity number used, so new content can continue numbering. */
export function maxEntityNumber(annotatedParagraphs) {
  let max = 0;
  for (const ap of annotatedParagraphs) for (const m of ap.matchAll(/\|e(\d+)(?=\]\]|->|\|)/gi)) max = Math.max(max, Number(m[1]));
  for (const ap of annotatedParagraphs) for (const m of ap.matchAll(/->e(\d+)/gi)) max = Math.max(max, Number(m[1]));
  return max;
}

/** List of entities "e1: text" for prompts, one per id. */
export function entityGlossary(annotatedParagraphs) {
  const ex = extract(annotatedParagraphs);
  const seen = new Map();
  for (const e of ex.entities) if (!seen.has(e.id)) seen.set(e.id, e.text);
  return [...seen.entries()].map(([id, text]) => `${id}: ${text}`).join('\n');
}

/**
 * [tool compose] (process 16 / 18): merge per-paragraph diagrams into one,
 * joining nodes that share an entity id. Paragraphs in `hidden` are left out.
 * @param {Diagram[]} diagrams
 * @param {Set<number>} [hidden]
 */
export function composeMergedDiagram(diagrams, hidden = new Set()) {
  /** @type {Map<string, {id:string,label:string,paragraphs:number[]}>} */
  const nodes = new Map();
  const edges = new Map();
  for (const d of diagrams) {
    if (hidden.has(d.p)) continue;
    for (const n of d.nodes) {
      const cur = nodes.get(n.id);
      if (cur) { if (!cur.paragraphs.includes(d.p)) cur.paragraphs.push(d.p); } else nodes.set(n.id, { ...n, paragraphs: [d.p] });
    }
    for (const e of d.edges) {
      const key = `${e.source}|${e.target}|${e.label.toLowerCase()}`;
      const cur = edges.get(key);
      if (cur) { if (!cur.paragraphs.includes(d.p)) cur.paragraphs.push(d.p); } else edges.set(key, { ...e, paragraphs: [d.p] });
    }
  }
  return { p: -1, nodes: [...nodes.values()], edges: [...edges.values()] };
}

/** [tool match] (process 19): node keys of the merged diagram that come from paragraph p. */
export function paragraphNodes(merged, p) {
  const keys = new Set();
  for (const n of merged.nodes) if (n.paragraphs.includes(p)) keys.add(`n:${n.id}`);
  for (const e of merged.edges) if (e.paragraphs.includes(p)) keys.add(`r:${e.id}`);
  return keys;
}

/**
 * [tool translate] (process 4): markdown outline -> indented plain-text outline.
 * @param {string} markdown
 */
export function translateOutline(markdown) {
  const lines = stripFences(markdown).split('\n');
  const out = [];
  let base = 0; // bullets sit one level below the most recent heading
  for (const raw of lines) {
    if (!raw.trim()) continue;
    const clean = (s) => s.replace(/\*\*|__|`/g, '').replace(/(^|\s)[*_](\S[^*_]*)[*_]/g, '$1$2').trim();
    const h = raw.match(/^\s*(#{1,6})\s+(.*)$/);
    if (h) { const hd = h[1].length - 1; base = hd + 1; out.push(`${'  '.repeat(hd)}${clean(h[2])}`); continue; }
    const b = raw.match(/^(\s*)(?:[-*+]|\d+[.)])\s+(.*)$/);
    if (b) {
      const depth = Math.floor(b[1].replace(/\t/g, '  ').length / 2) + base;
      out.push(`${'  '.repeat(depth)}• ${clean(b[2])}`);
      continue;
    }
    out.push(clean(raw));
  }
  return out.join('\n');
}
