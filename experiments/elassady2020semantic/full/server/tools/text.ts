// tool_1: linguistic preprocessing, keyword extraction, and descriptor scoring.
import type { Doc, Keyword } from '../../shared/types.ts';

const STOP = new Set(
  `a about above across after afterwards again against all almost alone along already also although always am among amongst an and another any anyhow anyone anything anyway anywhere are around as at back be became because become becomes becoming been before beforehand behind being below beside besides between beyond both but by can cannot could did do does doing done down due during each eg either else elsewhere enough etc even ever every everyone everything everywhere except few first for former formerly from further get gets getting give given gives go goes going got had has have having he hence her here hereafter hereby herein hereupon hers herself him himself his how however i ie if in indeed instead into is it its itself just keep last latter least less like likely made make makes making many may me meanwhile might more moreover most mostly much must my myself namely near nearly need needs neither never nevertheless new next no nobody none noone nor not nothing now nowhere of off often on once one only onto or other others otherwise our ours ourselves out over own part per perhaps put rather re really said same say says see seem seemed seeming seems several she should show shows since so some somehow someone something sometime sometimes somewhere still such take taken than that the their them themselves then thence there thereafter thereby therefore therein thereupon these they this those though three through throughout thru thus to together too toward towards two under until up upon us use used uses using very via was we well were what whatever when whence whenever where whereafter whereas whereby wherein whereupon wherever whether which while who whoever whole whom whose why will with within without would yet you your yours yourself yourselves year years week weeks month months day days time times way ways people new now also one two three four five six seven eight nine ten first second third last many much more most around across including include includes included according told says said across without within among another every each lot lots kind sort thing things want wants wanted help helps helped look looks looked come comes came call called calls found find finds early late recent recently today yesterday tomorrow percent million billion thousand hundred dozen several however although though still yet almost around since able across among amid big small large high low long short old young good better best bad worse worst great little own same different number numbers set sets put puts run runs ran point points end ends began begin begins start starts started part parts place places help helping helped urge urged urging watch watching watched bring brings brought left right report reported reporting warn warned warning visit visits write writes wrote testing struggling struggle struggled remain remains remained improve improved improving plan plans planned official officials expert experts researcher researchers group groups standard standards higher lower fell rose rising falling`.split(
    /\s+/,
  ),
);

/** Light, deterministic normalisation of plural forms. */
const IRREGULAR: Record<string, string> = {
  species: 'species', series: 'series', news: 'news', measles: 'measles', diabetes: 'diabetes', buses: 'bus',
  movies: 'movie', cookies: 'cookie', analyses: 'analysis', crises: 'crisis', theses: 'thesis', lives: 'life',
  wives: 'wife', knives: 'knife', leaves: 'leaf', shelves: 'shelf', wolves: 'wolf', taxes: 'tax', boxes: 'box',
  viruses: 'virus', campuses: 'campus', emissions: 'emission', gases: 'gas', classes: 'class', bases: 'base',
  goes: 'go', heroes: 'hero', potatoes: 'potato', tomatoes: 'tomato', matches: 'match', coaches: 'coach',
  churches: 'church', batches: 'batch', approaches: 'approach', patches: 'patch', switches: 'switch',
  branches: 'branch', searches: 'search', speeches: 'speech', beaches: 'beach', fisheries: 'fishery',
};
const KEEP_ICS = /(physics|economics|politics|ethics|statistics|athletics|mathematics|robotics|genetics|analytics|electronics|logistics|graphics|genomics)$/;

export function normalizeToken(t: string): string {
  if (IRREGULAR[t]) return IRREGULAR[t];
  if (KEEP_ICS.test(t)) return t;
  if (t.length > 4 && t.endsWith('ies')) return t.slice(0, -3) + 'y';
  if (t.length > 4 && t.endsWith('sses')) return t.slice(0, -2);
  if (t.length > 4 && /(ches|shes|xes)$/.test(t)) return t.slice(0, -2);
  if (t.length > 3 && t.endsWith('s') && !/(ss|us|is|ous|as|ws)$/.test(t)) return t.slice(0, -1);
  return t;
}

export function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[a-z][a-z'-]*[a-z]/g) ?? [])
    .map((t) => t.replace(/'s$/, '').replace(/'/g, ''))
    .filter((t) => t.length >= 3 && !STOP.has(t))
    .map(normalizeToken)
    .filter((t) => !STOP.has(t));
}

export interface TextIndex {
  docTokens: Map<string, string[]>;
  df: Map<string, number>;
  tf: Map<string, Map<string, number>>; // doc -> word -> count
  N: number;
}

export function indexDocuments(docs: Doc[]): TextIndex {
  const docTokens = new Map<string, string[]>();
  const df = new Map<string, number>();
  const tf = new Map<string, Map<string, number>>();
  for (const d of docs) {
    const toks = tokenize(`${d.title} ${d.text}`);
    docTokens.set(d.id, toks);
    const counts = new Map<string, number>();
    for (const t of toks) counts.set(t, (counts.get(t) ?? 0) + 1);
    tf.set(d.id, counts);
    for (const w of counts.keys()) df.set(w, (df.get(w) ?? 0) + 1);
  }
  return { docTokens, df, tf, N: docs.length };
}

export function idf(index: TextIndex, w: string): number {
  return Math.log((1 + index.N) / (1 + (index.df.get(w) ?? 0))) + 1;
}

/** tool_1 extract: corpus_keywords_1 from documents_1 (summed sublinear TF-IDF). */
export function extractKeywords(index: TextIndex, limit = 400): Keyword[] {
  const maxDf = Math.max(3, Math.floor(index.N * 0.5));
  const minDf = index.N >= 20 ? 2 : 1;
  const scores = new Map<string, number>();
  for (const counts of index.tf.values()) {
    for (const [w, c] of counts) {
      const d = index.df.get(w) ?? 0;
      if (d < minDf || d > maxDf) continue;
      scores.set(w, (scores.get(w) ?? 0) + (1 + Math.log(c)) * idf(index, w));
    }
  }
  return [...scores.entries()]
    .map(([word, score]) => ({ word, score, df: index.df.get(word) ?? 0 }))
    .sort((a, b) => b.score - a.score || a.word.localeCompare(b.word))
    .slice(0, limit);
}

/**
 * tool_1 evaluate: descriptor_scores_1 — how descriptive each keyword is for the corpus, in [0,1].
 * Combines corpus salience (summed TF-IDF) with burstiness (how concentrated a word is in the docs it occurs in).
 */
export function descriptorScores(index: TextIndex, words: string[]): Record<string, number> {
  const raw: Record<string, number> = {};
  for (const w of words) {
    let total = 0;
    let occ = 0;
    for (const counts of index.tf.values()) {
      const c = counts.get(w);
      if (c) {
        total += (1 + Math.log(c)) * idf(index, w);
        occ += c;
      }
    }
    const df = index.df.get(w) ?? 0;
    const burst = df ? occ / df : 0;
    raw[w] = total * (0.7 + 0.3 * Math.min(burst, 3) / 3);
  }
  const vals = Object.values(raw);
  const max = Math.max(1e-9, ...vals);
  const out: Record<string, number> = {};
  for (const w of words) out[w] = Math.sqrt(raw[w] / max);
  return out;
}

/** tool_4 extract: document_keywords_1 for one document (top TF-IDF terms). */
export function documentKeywords(index: TextIndex, docId: string, vocabulary?: Set<string>, limit = 10) {
  const counts = index.tf.get(docId);
  if (!counts) return [];
  return [...counts.entries()]
    .filter(([w]) => (index.df.get(w) ?? 0) >= 1 && (!vocabulary || vocabulary.has(w)))
    .map(([word, c]) => ({ word, score: (1 + Math.log(c)) * idf(index, word) }))
    .sort((a, b) => b.score - a.score || a.word.localeCompare(b.word))
    .slice(0, limit);
}
