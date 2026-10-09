// tool_2 — natural language processing library: feature extraction (linguistic_features)
// and the WordNet lookup used by soft-match pattern elements.
import winkNLP from 'wink-nlp';
import model from 'wink-eng-lite-web-model';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const nlp = winkNLP(model);
const its = nlp.its;

export const STOPWORDS = new Set(
  'a an the and or but if of to in on at by for with from as is are was were be been being am do does did have has had i me my we our you your he she it its they them their this that these those there here so too very just not no than then there what which who whom when where why how can could would should will shall may might must also all any some such only own same s t don isn'.split(' ')
);

/** @typedef {{text:string, lower:string, lemma:string, pos:string, ent:string|null, start:number, end:number}} Token */

const featureCache = new Map(); // text -> Token[]

/**
 * tool_2 extract: tokens, lemmas, parts of speech and entities with character offsets.
 * Punctuation is dropped; patterns match over the remaining token stream.
 * @param {string} text
 * @returns {Token[]}
 */
export function extractFeatures(text) {
  if (featureCache.has(text)) return featureCache.get(text);
  const doc = nlp.readDoc(text);
  const raw = [];
  doc.tokens().each((t) => {
    raw.push({ text: t.out(), lemma: t.out(its.lemma), pos: t.out(its.pos), type: t.out(its.type) });
  });
  // entity type per token index
  const entOf = new Array(raw.length).fill(null);
  doc.entities().each((e) => {
    const [a, b] = e.out(its.span);
    for (let i = a; i <= b; i++) entOf[i] = e.out(its.type);
  });
  const tokens = [];
  let cursor = 0;
  raw.forEach((r, i) => {
    const at = text.indexOf(r.text, cursor);
    const start = at >= 0 ? at : cursor;
    const end = start + r.text.length;
    cursor = at >= 0 ? end : cursor;
    if (r.type === 'punctuation' || r.pos === 'PUNCT' || r.pos === 'SYM' || r.type === 'emoji') return;
    tokens.push({
      text: r.text,
      lower: r.text.toLowerCase(),
      lemma: (r.lemma || r.text).toLowerCase(),
      pos: r.pos,
      ent: entOf[i],
      start,
      end,
    });
  });
  featureCache.set(text, tokens);
  return tokens;
}

// ---------- WordNet (wordnet-db) synonyms for soft match ----------
const require = createRequire(import.meta.url);
const WN_DIR = require('wordnet-db').path;
const WN_POS = ['noun', 'verb', 'adj', 'adv'];
let wnIndex = null; // Map lemma -> [{pos, offsets}]
const wnData = {};

function loadWordNet() {
  if (wnIndex) return;
  wnIndex = new Map();
  for (const pos of WN_POS) {
    const lines = fs.readFileSync(path.join(WN_DIR, `index.${pos}`), 'utf8').split('\n');
    for (const line of lines) {
      if (!line || line.startsWith(' ')) continue;
      const p = line.trim().split(' ');
      const lemma = p[0];
      const synsetCnt = +p[2];
      const pCnt = +p[3];
      const offsets = p.slice(4 + pCnt + 2, 4 + pCnt + 2 + synsetCnt).map(Number);
      if (!wnIndex.has(lemma)) wnIndex.set(lemma, []);
      wnIndex.get(lemma).push({ pos, offsets });
    }
    wnData[pos] = fs.readFileSync(path.join(WN_DIR, `data.${pos}`));
  }
}

const POS_OF = { n: 'noun', v: 'verb', a: 'adj', s: 'adj', r: 'adv' };
function synsetWords(pos, offset, followSimilar = false) {
  const buf = wnData[pos];
  const nl = buf.indexOf(10, offset);
  const line = buf.toString('utf8', offset, nl);
  const p = line.split(' ');
  const wCnt = parseInt(p[3], 16);
  const words = [];
  for (let i = 0; i < wCnt; i++) words.push(p[4 + i * 2].replace(/\(.*\)$/, '').toLowerCase());
  if (followSimilar) {
    // adjectives: also follow "similar to" (&) pointers, e.g. rude -> impolite
    let k = 4 + wCnt * 2;
    const pCnt = +p[k++];
    for (let i = 0; i < pCnt; i++, k += 4) {
      if (p[k] === '&') words.push(...synsetWords(POS_OF[p[k + 2]], +p[k + 1]));
    }
  }
  return words;
}

const synCache = new Map();
/**
 * Default soft-match synonym list for an anchor word: words sharing one of the
 * first three WordNet senses per part of speech (single words only).
 * @param {string} word
 * @returns {string[]}
 */
export function wordnetSynonyms(word) {
  if (synCache.has(word)) return synCache.get(word);
  loadWordNet();
  const out = new Set();
  for (const entry of wnIndex.get(word) || []) {
    for (const [i, off] of entry.offsets.slice(0, 3).entries()) {
      for (const w of synsetWords(entry.pos, off, entry.pos === 'adj' && i < 2)) if (w !== word && !w.includes('_')) out.add(w);
    }
  }
  const list = [...out].slice(0, 30);
  synCache.set(word, list);
  return list;
}
