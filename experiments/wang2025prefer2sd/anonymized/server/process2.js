// Process 2 — similarity search around one query item (also reused by process 3 with r25 as the query).
// r7 + r11 -[tool_3 match]-> r12* ; human specify r13 ;
// -[tool_3 select]-> r14* -[tool_3 compose]-> r15 -[model_3 evaluate]-> r16
// -[tool_3 select]-> r17 -[tool_4 evaluate]-> r18 ; human modify r13 -> loop back to r12* + r13
import { callModel } from './llm.js';
import { dist, metaDistanceFn, zscore } from './vec.js';
import { groupCols, metaCols } from './process1.js';

export const CHANNELS = ['structure', 'image', 'meta'];

/** Fill and clamp an instruction record r13 coming from the form. */
export function normalizeR13(input = {}, r7) {
  const clamp = (x, lo, hi, d) => (Number.isFinite(Number(x)) ? Math.min(hi, Math.max(lo, Number(x))) : d);
  const weights = Object.fromEntries(CHANNELS.map((c) => [c, clamp(input.weights?.[c], 0, 1, 1)]));
  if (CHANNELS.every((c) => weights[c] === 0)) throw new Error('r13: at least one channel weight must be above 0');
  const filters = {};
  const cols = r7 ? Object.fromEntries(r7.columns.map((c) => [c.name, c])) : {};
  for (const [k, v] of Object.entries(input.filters || {})) {
    if (!cols[k] || cols[k].group) continue;
    if (cols[k].type === 'category' && v !== '' && v != null) filters[k] = { eq: String(v) };
    if (cols[k].type === 'number' && v && (v.min !== '' || v.max !== '')) {
      const f = {};
      if (v.min !== '' && v.min != null && Number.isFinite(Number(v.min))) f.min = Number(v.min);
      if (v.max !== '' && v.max != null && Number.isFinite(Number(v.max))) f.max = Number(v.max);
      if (Object.keys(f).length) filters[k] = f;
    }
  }
  return {
    weights,
    perChannel: Math.round(clamp(input.perChannel, 3, 50, 15)),
    k: Math.round(clamp(input.k, 1, 30, 8)),
    filters,
    criterion: String(input.criterion ?? '').slice(0, 500),
    minRelevance: clamp(input.minRelevance, 0, 1, 0.5),
  };
}

/** tool_3 match: nearest neighbours of the query in each channel -> r12* (one table per channel). */
export function matchR12(r7, queryId, perChannel = 50) {
  const q = r7.rows.find((r) => r.id === queryId);
  if (!q) throw new Error(`unknown query item ${queryId}`);
  const others = r7.rows.filter((r) => r.id !== queryId);
  const channelDist = {};
  for (const ch of ['structure', 'image']) {
    const cols = groupCols(r7, ch);
    const Z = zscore(r7.rows.map((r) => cols.map((c) => r[c])));
    const byId = Object.fromEntries(r7.rows.map((r, i) => [r.id, Z[i]]));
    channelDist[ch] = (r) => dist(byId[q.id], byId[r.id]);
  }
  const md = metaDistanceFn(r7.rows, metaCols(r7));
  channelDist.meta = (r) => md(q, r);
  return CHANNELS.map((channel) => ({
    channel,
    rows: others
      .map((r) => ({ id: r.id, distance: +channelDist[channel](r).toFixed(4), item: r }))
      .sort((a, b) => a.distance - b.distance)
      .slice(0, perChannel)
      .map((r, i) => ({ ...r, rank: i + 1 })),
  }));
}

function passes(item, filters) {
  for (const [k, f] of Object.entries(filters)) {
    if (f.eq != null && String(item[k]) !== f.eq) return false;
    if (f.min != null && !(item[k] >= f.min)) return false;
    if (f.max != null && !(item[k] <= f.max)) return false;
  }
  return true;
}

/** tool_3 select: apply r13's filters and per-channel depth to each candidate table -> r14*. */
export function selectR14(r12, r13) {
  return r12.map((t) => ({
    channel: t.channel,
    rows: t.rows.slice(0, r13.perChannel).filter((r) => passes(r.item, r13.filters)),
  }));
}

/** tool_3 compose: weighted reciprocal-rank fusion of r14* -> one ranked table r15 (top k). */
export function composeR15(r14, r13, K = 10) {
  const acc = new Map();
  for (const t of r14) {
    const w = r13.weights[t.channel];
    if (!w) continue;
    for (const r of t.rows) {
      const e = acc.get(r.id) || { id: r.id, item: r.item, score: 0, ranks: {} };
      e.score += w / (K + r.rank);
      e.ranks[t.channel] = r.rank;
      acc.set(r.id, e);
    }
  }
  return [...acc.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, r13.k)
    .map((e, i) => ({ ...e, score: +e.score.toFixed(4), fusedRank: i + 1 }));
}

const describe = (item) =>
  Object.entries(item)
    .filter(([k]) => !/^[gv]_/.test(k))
    .map(([k, v]) => `${k}=${v}`)
    .join(', ');

/** model_3 evaluate: judge each fused result's relevance to the query under the criterion -> r16. */
export async function evaluateR16(r11, r15, r13) {
  if (!r15.length) return [];
  const ids = r15.map((r) => r.id);
  const out = await callModel({
    role: 'model_3',
    system:
      'You are a relevance judge for a similarity search over a dataset. You compare each candidate with the query item and rate how relevant it is as a "similar item", following the user\'s criterion when one is given.',
    prompt:
      `Query item: ${describe(r11)}\n` +
      `Criterion: ${r13.criterion || '(none: judge overall similarity of structure and attributes)'}\n\n` +
      `Candidates:\n${r15.map((r) => `${r.id}: ${describe(r.item)}`).join('\n')}\n\n` +
      'Return [{"id": string, "relevance": number 0..1, "reason": short string}] with one entry per candidate id.',
    validate: (arr) => {
      if (!Array.isArray(arr)) throw new Error('expected an array');
      const byId = new Map(arr.map((x) => [String(x.id), x]));
      return ids.map((id) => {
        const x = byId.get(id);
        if (!x) throw new Error(`no judgement for ${id}`);
        return { id, relevance: Math.min(1, Math.max(0, Number(x.relevance) || 0)), reason: String(x.reason || '') };
      });
    },
  });
  return out;
}

/** tool_3 select: keep results whose relevance meets r13.minRelevance -> r17. */
export function selectR17(r15, r16, r13) {
  const j = new Map(r16.map((x) => [x.id, x]));
  return r15
    .map((r) => ({ ...r, relevance: j.get(r.id)?.relevance ?? 0, reason: j.get(r.id)?.reason ?? '' }))
    .filter((r) => r.relevance >= r13.minRelevance)
    .sort((a, b) => b.relevance - a.relevance || a.fusedRank - b.fusedRank);
}

/** tool_4 evaluate: metrics of the final result set -> r18. */
export function evaluateR18(r11, r17, r13) {
  const n = r17.length;
  const mean = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
  const active = CHANNELS.filter((c) => r13.weights[c] > 0);
  const chCount = r17.map((r) => active.filter((c) => r.ranks[c]).length);
  return {
    query: r11.id,
    results: n,
    requested: r13.k,
    meanRelevance: +mean(r17.map((r) => r.relevance)).toFixed(3),
    minRelevance: n ? Math.min(...r17.map((r) => r.relevance)) : null,
    channelAgreement: +(n ? chCount.filter((c) => c >= 2).length / n : 0).toFixed(3),
    perChannelShare: Object.fromEntries(active.map((c) => [c, +(n ? r17.filter((r) => r.ranks[c]).length / n : 0).toFixed(3)])),
    filtersApplied: Object.keys(r13.filters).length,
  };
}

/** Steps after human specify/modify: P2.4–P2.8 (or P3.9–P3.13). Returns one round. */
export async function runSearchRound(r11, r12, r13, onProgress = () => {}) {
  onProgress('tool_3: filtering candidates');
  const r14 = selectR14(r12, r13);
  onProgress('tool_3: fusing rankings');
  const r15 = composeR15(r14, r13);
  onProgress('model_3: judging relevance');
  const r16 = await evaluateR16(r11, r15, r13);
  onProgress('tool_3: applying relevance threshold');
  const r17 = selectR17(r15, r16, r13);
  onProgress('tool_4: computing metrics');
  const r18 = evaluateR18(r11, r17, r13);
  return { r13, r14, r15, r16, r17, r18, at: new Date().toISOString() };
}
