// Process 2 — Organize Conversation Topics
// chat_messages -> [model_2 translate] -> conversation_embeddings -> [tool_2 assign] -> topic_clusters
// -> [model_1 generate]~ -> cluster_summaries -> [tool_3 match] -> conversation_topics
import { callModel } from './llm.js';
import { now } from './state.js';

export const SEGMENT_SIZE = 8; // messages per conversation segment
const MIN_SEGMENT = 3;

// Named semantic dimensions of the embedding produced by model_2.
export const EMBEDDING_DIMENSIONS = [
  'loops and iteration', 'string manipulation', 'arrays and lists', 'recursion',
  'conditionals and modulo arithmetic', 'runtime errors and exceptions', 'failing unit tests', 'syntax and language features',
  'algorithm design', 'dividing work and planning', 'asking for help', 'explaining to peers',
  'confusion or frustration', 'social or off-topic chat', 'deadlines and logistics', 'tools and environment',
];

export const DEFAULT_TOPIC_CATEGORIES = [
  { name: 'Loops & iteration', keywords: ['loop', 'iteration', 'for', 'index', 'bound', 'sum', 'even'] },
  { name: 'String manipulation', keywords: ['string', 'palindrome', 'reverse', 'case', 'regex', 'characters', 'punctuation'] },
  { name: 'Conditionals & FizzBuzz', keywords: ['fizzbuzz', 'fizz', 'buzz', 'modulo', 'condition', 'order', 'if'] },
  { name: 'Recursion', keywords: ['recursion', 'recursive', 'flatten', 'nested', 'stack', 'overflow', 'base', 'case'] },
  { name: 'Debugging test failures', keywords: ['debug', 'error', 'failing', 'test', 'bug', 'undefined', 'nan', 'exception'] },
  { name: 'Task coordination', keywords: ['coordination', 'divide', 'plan', 'split', 'work', 'organise', 'roles', 'compare'] },
  { name: 'Off-topic chat', keywords: ['off', 'topic', 'social', 'game', 'weekend', 'food', 'unrelated', 'chat'] },
];

/** Splits each group's chat into conversation segments of SEGMENT_SIZE messages. */
export function segmentConversations(state) {
  const convs = [];
  for (const g of state.groups) {
    const msgs = state.chat_messages.filter((m) => m.groupId === g.id);
    for (let i = 0; i < msgs.length; i += SEGMENT_SIZE) {
      const part = msgs.slice(i, i + SEGMENT_SIZE);
      if (part.length < MIN_SEGMENT) continue;
      convs.push({ id: `${g.id}-c${i / SEGMENT_SIZE + 1}`, groupId: g.id, messageIds: part.map((m) => m.id), start: part[0].time, end: part[part.length - 1].time });
    }
  }
  return convs;
}

const norm = (v) => { const n = Math.hypot(...v) || 1; return v.map((x) => x / n); };

/** model_2 translate: conversations -> vectors over EMBEDDING_DIMENSIONS. */
export async function embedConversations(convs, state) {
  if (!convs.length) return {};
  const text = (c) => c.messageIds.map((id) => state.chat_messages.find((m) => m.id === id)?.text).filter(Boolean).join(' / ');
  const D = EMBEDDING_DIMENSIONS.length;
  const schema = {
    type: 'object',
    properties: { vectors: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, vector: { type: 'array', items: { type: 'number' }, minItems: D, maxItems: D } }, required: ['id', 'vector'] } } },
    required: ['vectors'],
  };
  const prompt =
    `Dimensions (in order):\n${EMBEDDING_DIMENSIONS.map((d, i) => `${i + 1}. ${d}`).join('\n')}\n\n` +
    `Embed each conversation as a vector of ${D} numbers in [0,1], one per dimension in the order above.\n\n` +
    convs.map((c) => `${c.id}: ${text(c)}`).join('\n') +
    `\n\nReturn {"vectors":[{"id","vector"}]} with one entry per conversation id.`;
  const ids = new Set(convs.map((c) => c.id));
  return callModel({
    role: 'model_2', step: 'P2 · model_2 translate → conversation_embeddings', task: 'embedConversations',
    prompt, schema, input: { convs, state },
    validate: (out) => {
      const res = {};
      for (const v of out?.vectors || []) {
        if (!ids.has(v.id) || !Array.isArray(v.vector) || v.vector.length !== D) continue;
        const vec = v.vector.map((x) => Math.min(1, Math.max(0, Number(x) || 0)));
        res[v.id] = norm(vec.some((x) => x > 0) ? vec : vec.map(() => 1));
      }
      if (Object.keys(res).length < ids.size) throw new Error(`embeddings missing for ${ids.size - Object.keys(res).length} conversations`);
      return res;
    },
  });
}

// --- tool_2: k-means (cosine) with silhouette-selected k --------------------------------------------
const dist = (a, b) => 1 - a.reduce((s, x, i) => s + x * b[i], 0);

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }

export function kmeans(vectors, k, seed = 7) {
  const rand = rng(seed);
  const n = vectors.length;
  const centers = [vectors[Math.floor(rand() * n)]];
  while (centers.length < k) { // k-means++
    const d = vectors.map((v) => Math.min(...centers.map((c) => dist(v, c))) ** 2);
    const total = d.reduce((a, b) => a + b, 0);
    if (total === 0) { centers.push(vectors[centers.length % n]); continue; }
    let r = rand() * total; let i = 0;
    while (r > d[i] && i < n - 1) { r -= d[i]; i++; }
    centers.push(vectors[i]);
  }
  let assign = new Array(n).fill(0);
  for (let iter = 0; iter < 50; iter++) {
    const next = vectors.map((v) => { let b = 0; let bd = Infinity; centers.forEach((c, j) => { const dd = dist(v, c); if (dd < bd) { bd = dd; b = j; } }); return b; });
    const changed = next.some((x, i) => x !== assign[i]);
    assign = next;
    for (let j = 0; j < k; j++) {
      const members = vectors.filter((_, i) => assign[i] === j);
      if (members.length) centers[j] = norm(members[0].map((_, d) => members.reduce((s, m) => s + m[d], 0) / members.length));
    }
    if (!changed && iter > 0) break;
  }
  return assign;
}

export function silhouette(vectors, assign) {
  const n = vectors.length;
  const ks = [...new Set(assign)];
  if (ks.length < 2) return -1;
  let total = 0;
  for (let i = 0; i < n; i++) {
    const same = vectors.filter((_, j) => j !== i && assign[j] === assign[i]);
    if (!same.length) continue;
    const a = same.reduce((s, v) => s + dist(vectors[i], v), 0) / same.length;
    let b = Infinity;
    for (const k of ks) {
      if (k === assign[i]) continue;
      const o = vectors.filter((_, j) => assign[j] === k);
      b = Math.min(b, o.reduce((s, v) => s + dist(vectors[i], v), 0) / o.length);
    }
    total += (b - a) / Math.max(a, b, 1e-9);
  }
  return total / n;
}

/** tool_2 assign: cluster conversation embeddings. Returns {convId: clusterIndex}. */
export function clusterConversations(embeddings) {
  const ids = Object.keys(embeddings);
  const vecs = ids.map((id) => embeddings[id]);
  if (ids.length < 3) return Object.fromEntries(ids.map((id) => [id, 0]));
  let best = { score: -Infinity, assign: new Array(ids.length).fill(0) };
  for (let k = 2; k <= Math.min(7, ids.length - 1); k++) {
    const a = kmeans(vecs, k);
    const s = silhouette(vecs, a);
    if (s > best.score) best = { score: s, assign: a };
  }
  // renumber clusters 0..k-1 in order of first appearance
  const map = new Map();
  return Object.fromEntries(ids.map((id, i) => { if (!map.has(best.assign[i])) map.set(best.assign[i], map.size); return [id, map.get(best.assign[i])]; }));
}

/** model_1 generate~: short summary for every cluster. */
export async function summarizeClusters(clusters, state) {
  const byCluster = {};
  for (const [cid, k] of Object.entries(clusters)) (byCluster[k] ||= []).push(cid);
  const ks = Object.keys(byCluster);
  if (!ks.length) return [];
  const convText = (cid) => {
    const c = state.conversations.find((x) => x.id === cid);
    return c ? c.messageIds.map((id) => state.chat_messages.find((m) => m.id === id)?.text).filter(Boolean).join(' / ') : '';
  };
  const blocks = ks.map((k) => `Cluster ${k}:\n${byCluster[k].slice(0, 6).map((cid) => `  - ${convText(cid)}`).join('\n')}`).join('\n\n');
  const schema = {
    type: 'object',
    properties: { clusters: { type: 'array', items: { type: 'object', properties: { cluster: { type: 'integer' }, title: { type: 'string' }, summary: { type: 'string' } }, required: ['cluster', 'title', 'summary'] } } },
    required: ['clusters'],
  };
  const prompt =
    `Below are clusters of related student group conversations from a programming class (exercises: sumEvens, isPalindrome, fizzBuzz, recursive flatten).\n` +
    `For each cluster give a topic title (2–5 words) and a one-sentence summary of what the conversations are about.\n\n${blocks}\n\n` +
    `Return {"clusters":[{"cluster","title","summary"}]} with one entry per cluster.`;
  return callModel({
    role: 'model_1', step: 'P2 · model_1 generate~ → cluster_summaries', task: 'summarizeClusters',
    prompt, schema, input: { byCluster, state },
    validate: (out) => {
      const res = [];
      for (const c of out?.clusters || []) {
        if (!(String(c.cluster) in byCluster) || !c.title) continue;
        res.push({ cluster: Number(c.cluster), title: String(c.title).slice(0, 60), summary: String(c.summary || '').slice(0, 300), conversationIds: byCluster[c.cluster] });
      }
      for (const k of ks) if (!res.find((r) => String(r.cluster) === k)) res.push({ cluster: Number(k), title: `Cluster ${k}`, summary: '(no summary returned)', conversationIds: byCluster[k] });
      return res;
    },
  });
}

const tokens = (s) => String(s).toLowerCase().match(/[a-z]+/g)?.filter((w) => w.length > 2) || [];
function cosineTokens(a, b) {
  const ca = {}; const cb = {};
  a.forEach((w) => (ca[w] = (ca[w] || 0) + 1));
  b.forEach((w) => (cb[w] = (cb[w] || 0) + 1));
  let dot = 0;
  for (const w in ca) if (cb[w]) dot += ca[w] * cb[w];
  const n = Math.hypot(...Object.values(ca)) * Math.hypot(...Object.values(cb));
  return n ? dot / n : 0;
}

/** tool_3 match: match cluster summaries against existing topic categories; unmatched clusters add a new category. */
export function matchTopics(clusterSummaries, categories, threshold = 0.18) {
  const cats = categories.map((c) => ({ ...c }));
  const conversationTopics = {};
  const clusterTopics = {};
  for (const cs of clusterSummaries) {
    const words = [...tokens(cs.title), ...tokens(cs.title), ...tokens(cs.summary)];
    let best = null; let bestScore = 0;
    for (const c of cats) {
      const s = cosineTokens(words, [...tokens(c.name), ...c.keywords]);
      if (s > bestScore) { bestScore = s; best = c; }
    }
    let topic;
    if (best && bestScore >= threshold) topic = best.name;
    else {
      topic = cs.title;
      cats.push({ name: cs.title, keywords: [...new Set(tokens(cs.title + ' ' + cs.summary))].slice(0, 12), createdFromCluster: true });
    }
    clusterTopics[cs.cluster] = { topic, score: +bestScore.toFixed(2) };
    for (const cid of cs.conversationIds) conversationTopics[cid] = topic;
  }
  return { conversationTopics, clusterTopics, categories: cats };
}

/** Projects embeddings to 2D (PCA via power iteration) for the Structure View. */
export function project2d(embeddings) {
  const ids = Object.keys(embeddings);
  if (!ids.length) return {};
  const X = ids.map((id) => embeddings[id]);
  const D = X[0].length;
  const mean = X[0].map((_, d) => X.reduce((s, v) => s + v[d], 0) / X.length);
  const C = X.map((v) => v.map((x, d) => x - mean[d]));
  const comps = [];
  for (let c = 0; c < 2; c++) {
    let v = Array.from({ length: D }, (_, i) => Math.sin(i + 1 + c));
    for (let it = 0; it < 60; it++) {
      let w = new Array(D).fill(0);
      for (const row of C) { const p = row.reduce((s, x, i) => s + x * v[i], 0); row.forEach((x, i) => (w[i] += p * x)); }
      for (const prev of comps) { const p = w.reduce((s, x, i) => s + x * prev[i], 0); w = w.map((x, i) => x - p * prev[i]); }
      v = norm(w);
    }
    comps.push(v);
  }
  return Object.fromEntries(ids.map((id, i) => [id, comps.map((v) => +C[i].reduce((s, x, d) => s + x * v[d], 0).toFixed(4))]));
}

/** Full process 2 run. Only new or grown segments are re-embedded. */
export async function runTopicModeling(state, log = () => {}) {
  if (state.topics_run?.status === 'running') return;
  state.topics_run = { status: 'running', time: now(state), error: null };
  try {
    state.conversations = segmentConversations(state);
    const stale = state.conversations.filter((c) => state.conversation_embeddings[c.id]?.messageCount !== c.messageIds.length);
    for (let i = 0; i < stale.length; i += 20) {
      const part = stale.slice(i, i + 20);
      const vecs = await embedConversations(part, state);
      for (const c of part) state.conversation_embeddings[c.id] = { vector: vecs[c.id], messageCount: c.messageIds.length };
    }
    const emb = Object.fromEntries(state.conversations.map((c) => [c.id, state.conversation_embeddings[c.id].vector]));
    state.topic_clusters = clusterConversations(emb);
    const summaries = await summarizeClusters(state.topic_clusters, state);
    const { conversationTopics, clusterTopics, categories } = matchTopics(summaries, state.topic_categories);
    state.cluster_summaries = summaries.map((s) => ({ ...s, topic: clusterTopics[s.cluster].topic, matchScore: clusterTopics[s.cluster].score }));
    state.conversation_topics = conversationTopics;
    state.topic_categories = categories;
    state.projection = project2d(emb);
    state.topics_run = { status: 'done', time: now(state), segmentsAtRun: state.conversations.length };
  } catch (e) {
    state.topics_run = { status: 'error', time: now(state), error: String(e.message || e) };
    log(`topic modeling failed: ${e.message}`);
  }
}
