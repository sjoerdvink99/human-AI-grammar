// Deterministic tools (tool_1, tool_2, tool_3) shared by the browser and the Node tests.
// Every exported function is named after the grammar step it implements.

/** r5: the categorical analysis lens and its fixed label sets. */
export const LENSES = {
  role: {
    name: 'Rhetorical role',
    labels: ['claim', 'evidence', 'example', 'transition', 'other'],
    fallback: 'other',
    describe: 'the rhetorical function the sentence plays in the document',
  },
  reliance: {
    name: 'AI reliance',
    labels: ['verbatim', 'paraphrased', 'inspired', 'independent'],
    fallback: 'independent',
    describe: 'how much the sentence relies on the linked AI suggestion text (verbatim copy, paraphrase, loosely inspired, or independent of it)',
  },
  tone: {
    name: 'Tone',
    labels: ['formal', 'neutral', 'informal', 'emotive'],
    fallback: 'neutral',
    describe: 'the tone/register of the sentence',
  },
};

export const LABEL_COLORS = {
  claim: '#4e79a7', evidence: '#59a14f', example: '#f28e2b', transition: '#b07aa1', other: '#bab0ac',
  verbatim: '#d1495b', paraphrased: '#edae49', inspired: '#66a182', independent: '#bab0ac',
  formal: '#4e79a7', neutral: '#bab0ac', informal: '#f28e2b', emotive: '#e15759',
  unlabeled: '#e6e6e6',
};

// ---------- text helpers ----------
export function splitSentences(text) {
  const out = [];
  const paras = String(text || '').split(/\n\s*\n/);
  paras.forEach((p, para) => {
    const flat = p.replace(/\s+/g, ' ').trim();
    if (!flat) return;
    const parts = flat.match(/[^.!?]+(?:[.!?]+["'”’)\]]*|$)/g) || [];
    for (const s of parts) {
      const t = s.trim();
      if (t) out.push({ text: t, para });
    }
  });
  // renumber paragraphs densely
  const map = new Map();
  for (const s of out) { if (!map.has(s.para)) map.set(s.para, map.size); s.para = map.get(s.para); }
  return out;
}

const tokens = s => (String(s).toLowerCase().match(/[\p{L}\p{N}']+/gu) || []);
const ngrams = (toks, n) => {
  const set = new Set();
  for (let i = 0; i + n <= toks.length; i++) set.add(toks.slice(i, i + n).join(' '));
  return set;
};

/** Fraction of the sentence's word bigrams (unigrams for very short sentences) that occur in the source. */
export function coverage(sentence, source) {
  const a = tokens(sentence), b = tokens(source);
  if (!a.length || !b.length) return 0;
  const n = a.length < 4 ? 1 : 2;
  const sa = ngrams(a, n), sb = ngrams(b, n);
  let hit = 0;
  for (const g of sa) if (sb.has(g)) hit++;
  return sa.size ? hit / sa.size : 0;
}

export const DERIVED_THRESHOLD = 0.25;
export const AI_THRESHOLD = 0.7;

// ---------- P1: tool_1 extract  (r1_2 + r2 + r3 -> r4) ----------
/**
 * Build the provenance graph r4 from the committed document and the assistant rounds.
 * @param {string} docText r1_2
 * @param {{id:string, prompt:string, suggestion:string}[]} rounds r2/r3 pairs, in order
 */
export function extractProvenanceGraph(docText, rounds) {
  const nodes = [], links = [];
  rounds.forEach((r, i) => {
    nodes.push({ id: `p${i + 1}`, kind: 'prompt', round: i + 1, text: r.prompt });
    nodes.push({ id: `s${i + 1}`, kind: 'suggestion', round: i + 1, text: r.suggestion });
    links.push({ source: `p${i + 1}`, target: `s${i + 1}`, kind: 'produced' });
  });
  const sentences = splitSentences(docText);
  sentences.forEach((s, k) => {
    const id = `t${k + 1}`;
    let best = 0, bestRound = null;
    rounds.forEach((r, i) => {
      const w = coverage(s.text, r.suggestion);
      if (w >= DERIVED_THRESHOLD) links.push({ source: `s${i + 1}`, target: id, kind: 'derived', weight: +w.toFixed(3) });
      if (w > best) { best = w; bestRound = i + 1; }
    });
    const origin = best >= AI_THRESHOLD ? 'ai' : best >= DERIVED_THRESHOLD ? 'mixed' : 'human';
    nodes.push({ id, kind: 'sentence', index: k + 1, para: s.para, text: s.text, origin, overlap: +best.toFixed(3), round: best >= DERIVED_THRESHOLD ? bestRound : null });
    if (k > 0) links.push({ source: `t${k}`, target: id, kind: 'next' });
  });
  return { nodes, links };
}

// ---------- P2: tool_2 select  (r4 + r5 -> r6) ----------
/** Keep every sentence and only the prompt/suggestion rounds that actually feed the document. */
export function selectSubgraph(r4, lens) {
  if (!LENSES[lens]) throw new Error(`Unknown lens ${lens}`);
  const usedRounds = new Set(
    r4.links.filter(l => l.kind === 'derived').map(l => Number(l.source.slice(1))),
  );
  const nodes = r4.nodes.filter(n => n.kind === 'sentence' || usedRounds.has(n.round));
  const ids = new Set(nodes.map(n => n.id));
  const links = r4.links.filter(l => ids.has(l.source) && ids.has(l.target));
  return { nodes: nodes.map(n => ({ ...n })), links: links.map(l => ({ ...l })), lens };
}

/** Context for model_2: sentences of r6, each with the AI text linked to it. */
export function labelingItems(r6) {
  const byId = new Map(r6.nodes.map(n => [n.id, n]));
  return r6.nodes.filter(n => n.kind === 'sentence').map(n => ({
    id: n.id,
    text: n.text,
    linkedSuggestions: r6.links
      .filter(l => l.kind === 'derived' && l.target === n.id)
      .map(l => byId.get(l.source)?.text || ''),
  }));
}

// ---------- P2: tool_2 assign  (r7 -> r8) ----------
/**
 * Validate raw model labels r7 against the lens's fixed set and apply deterministic rules.
 * @returns {{id:string, label:string, source:'model'|'rule'|'fallback'}[]} r8
 */
export function assignLabels(r6, lens, r7) {
  const L = LENSES[lens];
  const raw = new Map((r7 || []).map(x => [x.id, String(x.label || '').toLowerCase().trim()]));
  const derived = new Map();
  for (const l of r6.links) if (l.kind === 'derived') derived.set(l.target, Math.max(derived.get(l.target) || 0, l.weight));
  return r6.nodes.filter(n => n.kind === 'sentence').map(n => {
    if (lens === 'reliance') {
      if (!derived.has(n.id)) return { id: n.id, label: 'independent', source: 'rule' };
      if (derived.get(n.id) >= 0.9) return { id: n.id, label: 'verbatim', source: 'rule' };
    }
    const m = raw.get(n.id);
    if (m && L.labels.includes(m)) return { id: n.id, label: m, source: 'model' };
    return { id: n.id, label: L.fallback, source: 'fallback' };
  });
}

// ---------- P2: tool_2 compose  (r6 + r8 -> r9) ----------
/**
 * Attach labels to the subgraph. Notes from an earlier r9 are carried over to
 * sentences whose text is unchanged.
 */
export function composeGraph(r6, r8, previous) {
  const lab = new Map(r8.map(x => [x.id, x]));
  const nodes = r6.nodes.map(n => n.kind === 'sentence'
    ? { ...n, label: lab.get(n.id)?.label || 'unlabeled', labelSource: lab.get(n.id)?.source }
    : { ...n });
  const notes = [];
  if (previous?.notes?.length) {
    const oldText = new Map(previous.nodes.map(n => [n.id, n.text]));
    const newByText = new Map();
    for (const n of nodes) if (n.kind === 'sentence' && !newByText.has(n.text)) newByText.set(n.text, n.id);
    for (const note of previous.notes) {
      const ids = note.nodeIds.map(id => newByText.get(oldText.get(id))).filter(Boolean);
      if (ids.length) notes.push({ ...note, nodeIds: ids });
    }
  }
  return { nodes, links: r6.links.map(l => ({ ...l })), lens: r6.lens, notes };
}

// ---------- P5: tool_2 modify  (r9_1 + r13 + r14 -> r9_2) ----------
export function addNote(r9, nodeIds, text) {
  const t = String(text || '').trim();
  if (!t) throw new Error('Note is empty');
  if (!nodeIds.length) throw new Error('Selection contains no nodes');
  const id = `n${(r9.notes?.length || 0) + 1}-${Date.now().toString(36)}`;
  return { ...r9, notes: [...(r9.notes || []), { id, text: t, nodeIds: [...nodeIds], created: new Date().toISOString() }] };
}

// ---------- P2/P3/P4/P5: tool_3 translate  (r9 -> r10 scene) ----------
export function wrapText(text, maxChars) {
  const words = String(text).replace(/\s+/g, ' ').trim().split(' ');
  const lines = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > maxChars && cur) { lines.push(cur); cur = w; }
    else cur = (cur + ' ' + w).trim();
  }
  if (cur) lines.push(cur);
  return lines;
}

/**
 * Lay out r9 as an SVG scene: prompt lane, suggestion lane, and sentence blocks
 * flowing in reading order, coloured by label.
 * @param {object} r9
 * @param {{width?:number, overlay?:null|{kind:'prompts'|'suggestions'|'note', highlight:string[], callouts:{title:string,text:string}[]}}} opts
 */
export function translateScene(r9, opts = {}) {
  const width = opts.width || 900;
  const pad = 20;
  const out = { width, height: 0, nodes: [], links: [], callouts: [], legend: [] };
  const rounds = r9.nodes.filter(n => n.kind === 'prompt').map(n => n.round);
  const laneX = new Map();
  rounds.forEach((r, i) => laneX.set(r, pad + 60 + ((width - 2 * pad - 80) * (i + 0.5)) / Math.max(rounds.length, 1)));

  const pos = new Map();
  for (const n of r9.nodes) {
    if (n.kind === 'prompt') pos.set(n.id, { x: laneX.get(n.round) - 18, y: 30, w: 36, h: 24 });
    if (n.kind === 'suggestion') pos.set(n.id, { x: laneX.get(n.round) - 18, y: 90, w: 36, h: 24 });
  }
  // sentence blocks
  let x = pad, y = rounds.length ? 170 : 30, lastPara = null;
  const rowH = 26, gap = 6;
  for (const n of r9.nodes.filter(n => n.kind === 'sentence')) {
    const w = Math.max(36, Math.min(260, n.text.length * 1.6));
    if (lastPara !== null && n.para !== lastPara) { x = pad; y += rowH + gap + 10; }
    else if (x + w > width - pad) { x = pad; y += rowH + gap; }
    pos.set(n.id, { x, y, w, h: rowH });
    x += w + gap;
    lastPara = n.para;
  }
  let bottom = y + rowH;

  const ov = opts.overlay || null;
  const hi = new Set(ov?.highlight || []);
  const noteCount = new Map();
  for (const note of r9.notes || []) for (const id of note.nodeIds) noteCount.set(id, (noteCount.get(id) || 0) + 1);

  for (const n of r9.nodes) {
    const p = pos.get(n.id);
    if (!p) continue;
    const base = { id: n.id, kind: n.kind, ...p, dim: !!ov && !hi.has(n.id), highlight: hi.has(n.id) };
    if (n.kind === 'sentence') {
      out.nodes.push({
        ...base,
        fill: LABEL_COLORS[n.label] || LABEL_COLORS.unlabeled,
        origin: n.origin,
        label: n.label,
        caption: String(n.index),
        title: `#${n.index} [${n.label}] (${n.origin}, overlap ${Math.round(n.overlap * 100)}%)\n${n.text}`,
        notes: noteCount.get(n.id) || 0,
        noteTexts: (r9.notes || []).filter(x => x.nodeIds.includes(n.id)).map(x => x.text),
      });
    } else {
      out.nodes.push({
        ...base,
        fill: n.kind === 'prompt' ? '#ffffff' : '#fff6d5',
        caption: (n.kind === 'prompt' ? 'P' : 'S') + n.round,
        title: `${n.kind === 'prompt' ? 'Prompt' : 'AI suggestion'} ${n.round}\n${n.text}`,
      });
    }
  }
  for (const l of r9.links) {
    const a = pos.get(l.source), b = pos.get(l.target);
    if (!a || !b || l.kind === 'next') continue;
    const x1 = a.x + a.w / 2, y1 = a.y + a.h, x2 = b.x + b.w / 2, y2 = b.y;
    const my = (y1 + y2) / 2;
    out.links.push({
      kind: l.kind,
      d: `M${x1},${y1} C${x1},${my} ${x2},${my} ${x2},${y2}`,
      opacity: l.kind === 'derived' ? 0.2 + 0.6 * l.weight : 0.7,
      highlight: !!ov && hi.has(l.source) && hi.has(l.target),
      dim: !!ov && !(hi.has(l.source) && hi.has(l.target)),
    });
  }
  if (ov?.callouts?.length) {
    let cy = bottom + 30;
    const maxChars = Math.floor((width - 2 * pad - 20) / 6.3);
    for (const c of ov.callouts) {
      const lines = wrapText(c.text, maxChars).slice(0, 14);
      const h = 26 + lines.length * 16 + 8;
      out.callouts.push({ x: pad, y: cy, w: width - 2 * pad, h, title: c.title, lines, kind: ov.kind });
      cy += h + 10;
    }
    bottom = cy;
  }
  const lens = LENSES[r9.lens];
  if (lens) out.legend = lens.labels.map(l => ({ label: l, color: LABEL_COLORS[l] }));
  out.height = bottom + pad;
  return out;
}

// ---------- P3/P4/P5: tool_3 extract (r10 + r11/12/13 -> r2 / r3 / node ids) ----------
/** Node ids in r10 whose geometry intersects the brushed rectangle. Tiny rectangles act as clicks. */
export function hitTest(scene, rect) {
  let { x, y, w, h } = normRect(rect);
  if (w < 4 && h < 4) { x -= 3; y -= 3; w = 6; h = 6; }
  return scene.nodes.filter(n => n.x < x + w && n.x + n.w > x && n.y < y + h && n.y + n.h > y).map(n => n.id);
}
export function normRect(r) {
  return { x: Math.min(r.x, r.x + r.w), y: Math.min(r.y, r.y + r.h), w: Math.abs(r.w), h: Math.abs(r.h) };
}

function roundsForSelection(r9, ids) {
  const byId = new Map(r9.nodes.map(n => [n.id, n]));
  const rounds = new Map(); // round -> Set(sentence ids)
  for (const id of ids) {
    const n = byId.get(id);
    if (!n) continue;
    if (n.kind === 'prompt' || n.kind === 'suggestion') { if (!rounds.has(n.round)) rounds.set(n.round, new Set()); }
    if (n.kind === 'sentence') {
      for (const l of r9.links) if (l.kind === 'derived' && l.target === id) {
        const r = Number(l.source.slice(1));
        if (!rounds.has(r)) rounds.set(r, new Set());
        rounds.get(r).add(id);
      }
    }
  }
  return { byId, rounds };
}

/** P3: recover the prompts (r2) behind the selected region. */
export function extractPrompts(r9, ids) {
  const { byId, rounds } = roundsForSelection(r9, ids);
  return [...rounds.entries()].sort((a, b) => a[0] - b[0]).map(([r, sids]) => ({
    round: r, nodeId: `p${r}`, text: byId.get(`p${r}`)?.text || '', sentenceIds: [...sids],
  }));
}

/** P4: recover the AI-generated text (r3) behind the selected region. */
export function extractSuggestions(r9, ids) {
  const { byId, rounds } = roundsForSelection(r9, ids);
  return [...rounds.entries()].sort((a, b) => a[0] - b[0]).map(([r, sids]) => ({
    round: r, nodeId: `s${r}`, text: byId.get(`s${r}`)?.text || '', sentenceIds: [...sids],
  }));
}
