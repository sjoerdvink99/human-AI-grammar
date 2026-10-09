// Pattern language (formal medium) + tool_1 (pattern synthesiser) + tool_2 match.
//
// A pattern is a space-separated sequence of elements, matched against consecutive tokens:
//   word        literal (case-insensitive) token text, e.g.  refund
//   [lemma]     any inflection of a lemma, e.g.            [break]
//   POS         universal part-of-speech tag, e.g.          ADJ
//   ENT:TYPE    named-entity type, e.g.                     ENT:MONEY
//   *           a gap of 0..3 arbitrary tokens
//   a|b         alternatives for one element, e.g.          [slow]|[lag]

const POS_TAGS = new Set(['ADJ', 'ADP', 'ADV', 'AUX', 'CCONJ', 'DET', 'INTJ', 'NOUN', 'NUM', 'PART', 'PRON', 'PROPN', 'PUNCT', 'SCONJ', 'SYM', 'VERB', 'X', 'SPACE']);
const MAX_GAP = 3;

class PatternError extends Error {}

function parseAtom(s) {
  if (/^\[[^\[\]\s]+\]$/.test(s)) return { kind: 'lemma', value: s.slice(1, -1).toLowerCase() };
  if (/^ENT:[A-Z_]+$/.test(s)) return { kind: 'ent', value: s.slice(4) };
  if (POS_TAGS.has(s)) return { kind: 'pos', value: s };
  if (/^[^\s\[\]|*]+$/.test(s)) return { kind: 'word', value: s.toLowerCase() };
  throw new PatternError(`Unrecognised element "${s}"`);
}

/** Parse pattern text into elements. Throws PatternError on invalid syntax. */
function parsePattern(text) {
  const parts = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) throw new PatternError('Pattern is empty');
  const els = parts.map((p) => (p === '*' ? { kind: 'gap' } : { kind: 'alt', atoms: p.split('|').map(parseAtom) }));
  if (els[0].kind === 'gap' || els[els.length - 1].kind === 'gap') throw new PatternError('A pattern cannot start or end with *');
  for (let i = 1; i < els.length; i++) if (els[i].kind === 'gap' && els[i - 1].kind === 'gap') throw new PatternError('Consecutive * gaps');
  return els;
}

function atomMatches(atom, tok) {
  switch (atom.kind) {
    case 'word': return tok.lower === atom.value;
    case 'lemma': return tok.lemma === atom.value;
    case 'pos': return tok.pos === atom.value;
    case 'ent': return tok.ent === atom.value;
    default: return false;
  }
}

function matchFrom(els, ei, tokens, ti) {
  if (ei === els.length) return ti; // exclusive end token
  const el = els[ei];
  if (el.kind === 'gap') {
    for (let g = 0; g <= MAX_GAP && ti + g <= tokens.length; g++) {
      const r = matchFrom(els, ei + 1, tokens, ti + g);
      if (r >= 0) return r;
    }
    return -1;
  }
  if (ti >= tokens.length) return -1;
  if (!el.atoms.some((a) => atomMatches(a, tokens[ti]))) return -1;
  return matchFrom(els, ei + 1, tokens, ti + 1);
}

/** All non-overlapping matches of parsed pattern over a token list -> [{startTok,endTok,start,end}] */
function matchTokens(els, tokens) {
  const out = [];
  for (let ti = 0; ti < tokens.length; ) {
    const end = matchFrom(els, 0, tokens, ti);
    if (end > ti) {
      out.push({ startTok: ti, endTok: end, start: tokens[ti].start, end: tokens[end - 1].end });
      ti = end;
    } else ti++;
  }
  return out;
}

/**
 * tool_2 match: pattern(s) x reviews -> matches.
 * @returns Array<{reviewId, start, end, text}>
 */
function matchPattern(patternText, reviews, features) {
  const els = parsePattern(patternText);
  const out = [];
  for (const r of reviews) {
    const f = features.get(r.id);
    for (const m of matchTokens(els, f.tokens)) out.push({ reviewId: r.id, start: m.start, end: m.end, text: r.text.slice(m.start, m.end) });
  }
  return out;
}

function matchedReviewIds(patternText, reviews, features) {
  let els;
  try { els = parsePattern(patternText); } catch { return new Set(); }
  const ids = new Set();
  for (const r of reviews) if (matchTokens(els, features.get(r.id).tokens).length) ids.add(r.id);
  return ids;
}

// ---------- labelled sets per code ----------

/** positives / negatives per code from annotations (label records). */
function labelSets(annotations, codes) {
  const byReview = new Map();
  for (const a of annotations) {
    if (!byReview.has(a.reviewId)) byReview.set(a.reviewId, []);
    byReview.get(a.reviewId).push(a);
  }
  const labelled = new Set(byReview.keys());
  const sets = {};
  for (const c of codes) {
    const pos = new Set(), neg = new Set();
    for (const [rid, anns] of byReview) {
      const mine = anns.filter((a) => a.codeId === c.id);
      if (mine.some((a) => a.polarity > 0)) pos.add(rid);
      else if (mine.some((a) => a.polarity < 0) || anns.some((a) => a.polarity > 0)) neg.add(rid);
    }
    sets[c.id] = { pos, neg };
  }
  return { sets, labelled };
}

function scorePattern(ids, pos, neg) {
  let tp = 0, fp = 0;
  for (const id of ids) { if (pos.has(id)) tp++; else if (neg.has(id)) fp++; }
  const precision = tp + fp ? tp / (tp + fp) : 0;
  const recall = pos.size ? tp / pos.size : 0;
  const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
  return { pos: tp, neg: fp, precision, recall, f1, coverage: ids.size };
}

// ---------- tool_1 generate ----------

const CONTENT_POS = new Set(['NOUN', 'VERB', 'ADJ', 'ADV', 'PROPN', 'NUM', 'INTJ']);

function elementOptions(tok) {
  if (tok.pos === 'PUNCT' || tok.pos === 'SPACE') return [];
  const opts = [];
  if (!/^[\[\]|*]/.test(tok.lower) && !/[\s\[\]|]/.test(tok.lower)) opts.push({ s: tok.lower, lexical: true });
  if (tok.lemma && tok.lemma !== tok.lower && !/[\s\[\]|]/.test(tok.lemma)) opts.push({ s: `[${tok.lemma}]`, lexical: true });
  if (tok.ent) opts.push({ s: `ENT:${tok.ent}`, lexical: false });
  if (CONTENT_POS.has(tok.pos)) opts.push({ s: tok.pos, lexical: false });
  return opts;
}

/** Enumerate candidate pattern strings from a token window. */
function enumerateFromTokens(tokens, into) {
  const toks = tokens; // punctuation yields no options, so n-grams never span it
  const opts = toks.map(elementOptions);
  const add = (elsArr) => {
    // need at least one lexical anchor that is not a stop-word ("the NOUN" is uninformative)
    if (!elsArr.some((e) => e.lexical && !e.stop)) return;
    into.add(elsArr.map((e) => e.s).join(' '));
  };
  for (let i = 0; i < toks.length; i++) {
    const oi = opts[i].map((o) => ({ ...o, stop: toks[i].stop }));
    for (const a of oi) if (a.lexical && !toks[i].stop) add([a]);
    for (let j = i + 1; j < Math.min(toks.length, i + 4); j++) {
      const oj = opts[j].map((o) => ({ ...o, stop: toks[j].stop }));
      for (const a of oi) for (const b of oj) {
        if (j > i + 1) {
          // skip-gram: two content words with a gap between them
          if (!toks[i].stop && !toks[j].stop && a.lexical && b.lexical) add([a, { s: '*', lexical: false, stop: true }, b]);
          continue;
        }
        add([a, b]);
        if (i + 2 < toks.length) {
          const ok = opts[i + 2].map((o) => ({ ...o, stop: toks[i + 2].stop }));
          for (const c of ok) {
            const n = [a, b, c].filter((e) => !e.lexical).length;
            if (n <= 1) add([a, b, c]);
          }
        }
      }
    }
  }
}

function simplicity(p) {
  // prefer shorter, more lexical, fewer gaps
  const parts = p.split(' ');
  return parts.length * 10 + parts.filter((x) => x === '*').length * 3 + parts.filter((x) => /^[A-Z]/.test(x)).length * 2;
}

/**
 * tool_1 generate: (reviews, codebook, annotations, linguistic_features) -> candidate_patterns*
 * For each code, enumerate generalisations of n-grams in positive reviews (or their evidence
 * spans when present), score them on the labelled reviews and keep the best non-redundant ones.
 */
function generateCandidates({ reviews, codes, annotations, features, perCode = 25, spanOnly = null }) {
  const { sets } = labelSets(annotations, codes);
  const result = [];
  for (const c of codes) {
    const { pos, neg } = sets[c.id];
    if (!pos.size && !(spanOnly && spanOnly.codeId === c.id)) continue;
    const strings = new Set();
    const support = new Map();
    const windows = [];
    if (spanOnly) {
      if (spanOnly.codeId !== c.id) continue;
      const f = features.get(spanOnly.reviewId);
      windows.push({ rid: spanOnly.reviewId, toks: f.tokens.filter((t) => t.start >= spanOnly.start && t.end <= spanOnly.end) });
    } else {
      for (const rid of pos) {
        const f = features.get(rid);
        if (!f) continue;
        const spans = annotations.filter((a) => a.reviewId === rid && a.codeId === c.id && a.polarity > 0 && a.span);
        if (spans.length) for (const a of spans) windows.push({ rid, toks: f.tokens.filter((t) => t.start >= a.span.start && t.end <= a.span.end) });
        else windows.push({ rid, toks: f.tokens });
      }
    }
    for (const w of windows) {
      const local = new Set();
      enumerateFromTokens(w.toks, local);
      for (const s of local) { strings.add(s); support.set(s, (support.get(s) || 0) + 1); }
    }
    const minSupport = spanOnly ? 1 : pos.size >= 3 ? 2 : 1;
    const scored = [];
    for (const s of strings) {
      if ((support.get(s) || 0) < minSupport) continue;
      const ids = matchedReviewIds(s, reviews, features);
      if (!ids.size) continue;
      // overly general patterns (match >60% of corpus) are not useful as evidence
      if (ids.size > Math.max(3, reviews.length * 0.6)) continue;
      const st = scorePattern(ids, pos, neg);
      if (!spanOnly && st.pos === 0) continue;
      scored.push({ pattern: s, ids, ...st });
    }
    scored.sort((a, b) => b.f1 - a.f1 || b.precision - a.precision || simplicity(a.pattern) - simplicity(b.pattern));
    // drop patterns whose match set duplicates a better one
    const seen = new Set();
    let n = 0;
    for (const s of scored) {
      const key = [...s.ids].sort().join(',');
      if (seen.has(key)) continue;
      seen.add(key);
      result.push({
        id: `cp_${c.id}_${hash(s.pattern)}`, codeId: c.id, pattern: s.pattern,
        pos: s.pos, neg: s.neg, precision: round(s.precision), recall: round(s.recall), f1: round(s.f1), coverage: s.coverage,
        source: spanOnly ? 'span' : 'annotations',
      });
      if (++n >= perCode) break;
    }
  }
  return result;
}

/** Re-score an arbitrary pattern for a code on the current labels. */
function scoreFor(patternText, codeId, { reviews, codes, annotations, features }) {
  const { sets } = labelSets(annotations, codes);
  const ids = matchedReviewIds(patternText, reviews, features);
  const s = sets[codeId] || { pos: new Set(), neg: new Set() };
  const st = scorePattern(ids, s.pos, s.neg);
  return { pos: st.pos, neg: st.neg, precision: round(st.precision), recall: round(st.recall), f1: round(st.f1), coverage: st.coverage };
}

/**
 * tool_1 select: candidate_patterns* -> prediction_patterns*
 * Greedy set cover per code: take patterns in F1 order that add uncovered positives and
 * have precision >= minPrecision. Human-edited (pinned) prediction patterns are kept.
 */
function selectPredictionPatterns(candidates, { reviews, features, codes, annotations, maxPerCode = 6, minPrecision = 0.5, pinned = [] }) {
  const { sets } = labelSets(annotations, codes);
  const out = [...pinned];
  for (const c of codes) {
    const own = candidates.filter((p) => p.codeId === c.id).sort((a, b) => b.f1 - a.f1 || b.precision - a.precision);
    const covered = new Set();
    for (const p of out.filter((q) => q.codeId === c.id)) for (const id of matchedReviewIds(p.pattern, reviews, features)) covered.add(id);
    let k = out.filter((q) => q.codeId === c.id).length;
    for (const p of own) {
      if (k >= maxPerCode) break;
      if (p.precision < minPrecision) continue;
      if (out.some((q) => q.pattern === p.pattern && q.codeId === p.codeId)) continue;
      const ids = matchedReviewIds(p.pattern, reviews, features);
      const gain = [...ids].filter((id) => sets[c.id].pos.has(id) && !covered.has(id)).length;
      if (gain === 0) continue;
      ids.forEach((id) => covered.add(id));
      out.push({ ...p, id: p.id.replace(/^cp_/, 'pp_') });
      k++;
    }
  }
  return out;
}

/**
 * tool_2 match: prediction patterns x reviews -> matched_spans* (evidence for predictions)
 */
function matchSpans(patterns, reviews, features, reviewIds = null) {
  const subset = reviewIds ? reviews.filter((r) => reviewIds.has(r.id)) : reviews;
  const out = [];
  for (const p of patterns) {
    let els;
    try { els = parsePattern(p.pattern); } catch { continue; }
    for (const r of subset) for (const m of matchTokens(els, features.get(r.id).tokens)) {
      out.push({ reviewId: r.id, patternId: p.id, codeId: p.codeId, start: m.start, end: m.end, text: r.text.slice(m.start, m.end) });
    }
  }
  return out;
}

/** tool_2 match (process 10): candidate_patterns* -> pattern_matches* {reviewId, patternIds} */
function patternMatches(patterns, reviews, features) {
  const byReview = new Map(reviews.map((r) => [r.id, []]));
  for (const p of patterns) for (const id of matchedReviewIds(p.pattern, reviews, features)) byReview.get(id).push(p.id);
  return reviews.map((r) => ({ reviewId: r.id, patternIds: byReview.get(r.id) }));
}

/**
 * tool_1 assign (process 7): codebook_2 + annotations_1 + reassigned_patterns -> annotations_2.
 * - annotations of merged codes move to the target code; of deleted codes are dropped
 * - names are refreshed from codebook_2
 * - a pattern reassigned from code A to code B relabels A-annotations of reviews it matches to B
 */
function reassignAnnotations({ codebook, annotations, mergeMap = {}, reassigned = [], reviews, features }) {
  const valid = new Set(codebook.codes.map((c) => c.id));
  const nameOf = Object.fromEntries(codebook.codes.map((c) => [c.id, c.name]));
  let out = [];
  for (const a of annotations) {
    let codeId = a.codeId;
    const seen = new Set();
    while (mergeMap[codeId] && !seen.has(codeId)) { seen.add(codeId); codeId = mergeMap[codeId]; }
    if (!valid.has(codeId)) continue;
    out.push({ ...a, codeId, codeName: nameOf[codeId] });
  }
  for (const p of reassigned) {
    if (!p.fromCodeId || p.fromCodeId === p.codeId || !valid.has(p.codeId)) continue;
    const ids = matchedReviewIds(p.pattern, reviews, features);
    out = out.map((a) => (a.codeId === p.fromCodeId && a.polarity > 0 && ids.has(a.reviewId)
      ? { ...a, codeId: p.codeId, codeName: nameOf[p.codeId], reassignedBy: p.id }
      : a));
  }
  // dedupe (same review, code, polarity, span)
  const key = (a) => `${a.reviewId}|${a.codeId}|${a.polarity}|${a.span ? a.span.start + '-' + a.span.end : ''}`;
  const m = new Map();
  for (const a of out) if (!m.has(key(a))) m.set(key(a), a);
  return [...m.values()];
}

function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}
const round = (x) => Math.round(x * 1000) / 1000;

module.exports = {
  PatternError, parsePattern, matchTokens, matchPattern, matchedReviewIds, labelSets,
  generateCandidates, selectPredictionPatterns, matchSpans, patternMatches, reassignAnnotations, scoreFor, hash,
};
