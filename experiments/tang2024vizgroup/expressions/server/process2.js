// Process 2: chat_messages -> conversation_embeddings -> topic_clusters -> cluster_summaries -> conversation_topics
import { callModel } from './llm.js';
import { EXERCISES } from './exercises.js';

// model_2 "translates" each message into a vector of scores on fixed semantic axes.
// (No embedding endpoint is available through the CLI; this is the swappable embedding step.)
export const AXES = [
  'asks for help', 'gives help or explanation', 'reports an error or failing test', 'mentions a specific test case',
  ...EXERCISES.map((e) => `about ${e.title} (${e.fn})`),
  'loops and iteration', 'strings and regular expressions', 'arrays and objects', 'JavaScript semantics (operators, types)',
  'planning or dividing work', 'negative emotion', 'positive emotion', 'unrelated to programming',
];

/** [model_2 translate] embed messages that have no vector yet. */
export async function embedMessages(state) {
  const have = new Set(state.conversation_embeddings.map((e) => e.messageId));
  const pending = state.chat_messages.filter((m) => !have.has(m.id));
  if (!pending.length) return [];
  const out = await callModel({
    role: 'model_2',
    system: `You are an embedding function. For each message output a vector of exactly ${AXES.length} numbers in [0,1], one per axis, in this order:\n${AXES.map((a, i) => `${i}. ${a}`).join('\n')}\nReturn JSON only.`,
    prompt: pending.map((m) => `${m.id}: ${m.text}`).join('\n'),
    schema: {
      type: 'object',
      properties: { vectors: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, v: { type: 'array', items: { type: 'number' } } }, required: ['id', 'v'] } } },
      required: ['vectors'],
    },
    mock: () => ({ vectors: pending.map((m) => ({ id: m.id, v: mockVector(m.text) })) }),
  });
  const ids = new Set(pending.map((m) => m.id));
  const added = [];
  for (const { id, v } of out.vectors || []) {
    if (!ids.has(id) || !Array.isArray(v) || v.length !== AXES.length || added.some((a) => a.messageId === id)) continue;
    added.push({ messageId: id, vector: v.map((x) => Math.min(1, Math.max(0, Number(x) || 0))) });
  }
  state.conversation_embeddings.push(...added);
  return added;
}

/** [tool_2 assign] k-means over all embeddings (deterministic k-means++ init). */
export function clusterEmbeddings(state, k) {
  const pts = state.conversation_embeddings;
  if (!pts.length) { state.topic_clusters = []; return []; }
  k = Math.max(1, Math.min(k ?? Math.round(Math.sqrt(pts.length / 2)) + 1, 7, pts.length));
  const X = pts.map((p) => p.vector);
  const rng = mulberry32(42);
  const centers = [X[0]];
  while (centers.length < k) {
    const d = X.map((x) => Math.min(...centers.map((c) => dist2(x, c))));
    const sum = d.reduce((a, b) => a + b, 0);
    let r = rng() * sum, i = 0;
    while (i < d.length - 1 && (r -= d[i]) > 0) i++;
    centers.push(X[i]);
  }
  let assign = new Array(X.length).fill(0);
  for (let iter = 0; iter < 50; iter++) {
    const next = X.map((x) => argmin(centers.map((c) => dist2(x, c))));
    const changed = next.some((a, i) => a !== assign[i]);
    assign = next;
    for (let c = 0; c < k; c++) {
      const members = X.filter((_, i) => assign[i] === c);
      if (members.length) centers[c] = members[0].map((_, j) => members.reduce((s, m) => s + m[j], 0) / members.length);
    }
    if (!changed && iter > 0) break;
  }
  // renumber clusters by size so ids are stable-ish and non-empty
  const sizes = {};
  assign.forEach((a) => (sizes[a] = (sizes[a] || 0) + 1));
  const order = Object.keys(sizes).sort((a, b) => sizes[b] - sizes[a]).map(Number);
  state.topic_clusters = pts.map((p, i) => ({ messageId: p.messageId, cluster: order.indexOf(assign[i]) }));
  return state.topic_clusters;
}

/** [model_1 generate]~ name and describe each cluster from its messages. */
export async function summarizeClusters(state) {
  const text = Object.fromEntries(state.chat_messages.map((m) => [m.id, m.text]));
  const byCluster = {};
  for (const { messageId, cluster } of state.topic_clusters) (byCluster[cluster] ||= []).push(text[messageId]);
  const ids = Object.keys(byCluster).map(Number);
  if (!ids.length) { state.cluster_summaries = []; return []; }
  const out = await callModel({
    role: 'model_1',
    system: 'You name topics of conversation in a programming class. For each cluster of chat messages give a short topic label (2-5 words) and a one-sentence summary. Labels must be distinct. Return JSON only.',
    prompt: ids.map((c) => `Cluster ${c} (${byCluster[c].length} messages):\n${byCluster[c].slice(0, 25).map((t) => `- ${t}`).join('\n')}`).join('\n\n'),
    schema: {
      type: 'object',
      properties: { clusters: { type: 'array', items: { type: 'object', properties: { cluster: { type: 'integer' }, topic: { type: 'string' }, summary: { type: 'string' } }, required: ['cluster', 'topic', 'summary'] } } },
      required: ['clusters'],
    },
    mock: () => ({ clusters: ids.map((c) => ({ cluster: c, topic: `Topic ${c + 1}`, summary: byCluster[c][0] })) }),
  });
  state.cluster_summaries = ids.map((c) => {
    const s = (out.clusters || []).find((x) => x.cluster === c);
    return { cluster: c, topic: s?.topic?.trim() || `Topic ${c + 1}`, summary: s?.summary?.trim() || '', size: byCluster[c].length };
  });
  return state.cluster_summaries;
}

/** [tool_3 match] attach the cluster's topic label to each message. */
export function matchTopics(state) {
  const topicOf = Object.fromEntries(state.cluster_summaries.map((c) => [c.cluster, c.topic]));
  const msg = Object.fromEntries(state.chat_messages.map((m) => [m.id, m]));
  state.conversation_topics = state.topic_clusters
    .filter((c) => msg[c.messageId] && topicOf[c.cluster] != null)
    .map((c) => ({ messageId: c.messageId, groupId: msg[c.messageId].groupId, studentId: msg[c.messageId].studentId, topic: topicOf[c.cluster] }));
  return state.conversation_topics;
}

const dist2 = (a, b) => a.reduce((s, x, i) => s + (x - b[i]) ** 2, 0);
const argmin = (a) => a.indexOf(Math.min(...a));
function mulberry32(a) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function mockVector(text) {
  const t = text.toLowerCase();
  const keys = [/\?/, /try|use|need|filter|check/, /error|fail/, /test/, /sum|even|negativ/, /palin|regex|level/, /word|freq|split|empty/, /loop|for/, /string|regex|lower/, /array|object|reduce/, /%|type/, /split the|deal|first|next/, /give up|hate|ugh|boring/, /thanks|nice|done/, /match|party|food|brb/];
  return AXES.map((_, i) => (keys[i] && keys[i].test(t) ? 1 : 0));
}
