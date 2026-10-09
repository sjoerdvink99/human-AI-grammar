// tool_2 match — interpretable pattern language and matcher.
//
// A pattern is a sequence of elements, written joined by "+":
//   word        exact word (case-insensitive)         e.g.  slow
//   [lemma]     any inflection of a lemma             e.g.  [wait]
//   (soft)      the word or one of its synonyms       e.g.  (rude)
//   $POS        a part of speech                      e.g.  $NOUN
//   #ENT        an entity type                        e.g.  #DURATION
//   *           a gap of 0–3 arbitrary tokens
import { extractFeatures, wordnetSynonyms } from './nlp.js';

export const MAX_GAP = 3;

/** @typedef {{t:'word'|'lemma'|'soft'|'pos'|'ent'|'wild', v:string}} Element */

export function elementToString(e) {
  switch (e.t) {
    case 'word': return e.v;
    case 'lemma': return `[${e.v}]`;
    case 'soft': return `(${e.v})`;
    case 'pos': return `$${e.v}`;
    case 'ent': return `#${e.v}`;
    case 'wild': return '*';
  }
}

export function patternKey(elements) {
  return elements.map(elementToString).join('+');
}

export function parsePattern(key) {
  return key.split('+').map((s) => {
    if (s === '*') return { t: 'wild', v: '*' };
    if (s.startsWith('[')) return { t: 'lemma', v: s.slice(1, -1) };
    if (s.startsWith('(')) return { t: 'soft', v: s.slice(1, -1) };
    if (s.startsWith('$')) return { t: 'pos', v: s.slice(1) };
    if (s.startsWith('#')) return { t: 'ent', v: s.slice(1) };
    return { t: 'word', v: s };
  });
}

/**
 * Synonym set used by a soft-match element: user overrides (process 5) win over WordNet.
 * @param {string} anchor
 * @param {Record<string,string[]>} softMatch
 */
export function softSet(anchor, softMatch = {}) {
  const list = softMatch[anchor] ?? wordnetSynonyms(anchor);
  return new Set([anchor, ...list.map((w) => w.toLowerCase())]);
}

function tokenMatches(e, tok, ctx) {
  switch (e.t) {
    case 'word': return tok.lower === e.v;
    case 'lemma': return tok.lemma === e.v;
    case 'soft': {
      let s = ctx.softCache.get(e.v);
      if (!s) { s = softSet(e.v, ctx.softMatch); ctx.softCache.set(e.v, s); }
      return s.has(tok.lemma) || s.has(tok.lower);
    }
    case 'pos': return tok.pos === e.v;
    case 'ent': return tok.ent === e.v;
    default: return false;
  }
}

/**
 * Find token spans [startIdx, endIdx] where a pattern matches.
 * @param {Element[]} elements
 * @param {import('./nlp.js').Token[]} tokens
 */
export function matchTokens(elements, tokens, ctx) {
  const spans = [];
  const rec = (ei, ti, startIdx) => {
    if (ei === elements.length) return ti - 1;
    const e = elements[ei];
    if (e.t === 'wild') {
      for (let gap = 0; gap <= MAX_GAP && ti + gap <= tokens.length; gap++) {
        const end = rec(ei + 1, ti + gap, startIdx);
        if (end !== -1) return end;
      }
      return -1;
    }
    if (ti >= tokens.length || !tokenMatches(e, tokens[ti], ctx)) return -1;
    return rec(ei + 1, ti + 1, startIdx);
  };
  for (let i = 0; i < tokens.length; i++) {
    const end = rec(0, i, i);
    if (end !== -1) spans.push([i, end]);
  }
  return spans;
}

export function makeMatchContext(softMatch) {
  return { softMatch: softMatch || {}, softCache: new Map() };
}

/**
 * tool_2 match: character spans of a pattern in a text.
 * @returns {{start:number,end:number}[]}
 */
export function matchText(elementsOrKey, text, ctx) {
  const elements = typeof elementsOrKey === 'string' ? parsePattern(elementsOrKey) : elementsOrKey;
  const tokens = extractFeatures(text);
  return matchTokens(elements, tokens, ctx).map(([a, b]) => ({ start: tokens[a].start, end: tokens[b].end }));
}

/** Does the pattern match anywhere in the review? */
export function matchesText(elementsOrKey, text, ctx) {
  return matchText(elementsOrKey, text, ctx).length > 0;
}
