// Output schemas for model steps and the validators that enforce representation constraints.
import { clamp01 } from './tools/store.js';

const str = { type: 'string' };
const prob = { type: 'number', minimum: 0, maximum: 1 };

export const knowledgeItemSchema = {
  type: 'object',
  properties: { content: str, scope: str, confidence: prob },
  required: ['content', 'scope', 'confidence'],
};

export const knowledgeListSchema = {
  type: 'object',
  properties: { user_knowledge: { type: 'array', items: knowledgeItemSchema } },
  required: ['user_knowledge'],
};

export const searchTaskSchema = {
  type: 'object',
  properties: {
    itemType: { ...str, description: 'the kind of item being searched for, e.g. "laptop"' },
    goal: { ...str, description: 'what the user wants to achieve' },
    constraints: { type: 'array', items: str, description: 'explicit constraints stated in the query' },
    searchQueries: { type: 'array', items: str, minItems: 1, maxItems: 3, description: 'web search engine queries' },
  },
  required: ['itemType', 'goal', 'constraints', 'searchQueries'],
};

export const similaritySchema = {
  type: 'object',
  properties: { scores: { type: 'array', items: { type: 'object', properties: { id: str, similarity: prob }, required: ['id', 'similarity'] } } },
  required: ['scores'],
};

export const relevantKnowledgeSchema = {
  type: 'object',
  properties: { relevant: { type: 'array', items: { type: 'object', properties: { knowledgeId: str, reason: str }, required: ['knowledgeId', 'reason'] } } },
  required: ['relevant'],
};

export const interestsSchema = {
  type: 'object',
  properties: { inferred_interests: { type: 'array', items: str, minItems: 3, maxItems: 8 } },
  required: ['inferred_interests'],
};

export const candidatesSchema = {
  type: 'object',
  properties: {
    question_candidates: {
      type: 'array',
      items: { type: 'object', properties: { knowledgeId: str, applicability: prob, reason: str }, required: ['knowledgeId', 'applicability', 'reason'] },
    },
  },
  required: ['question_candidates'],
};

export const strategySchema = {
  type: 'object',
  properties: { aspect: { type: 'string', enum: ['content', 'scope', 'both'] }, rationale: str },
  required: ['aspect', 'rationale'],
};

export const questionSchema = {
  type: 'object',
  properties: {
    question: str,
    explanation: { ...str, description: 'why the system is asking, shown to the user' },
    options: { type: 'array', items: str, minItems: 3, maxItems: 5 },
  },
  required: ['question', 'explanation', 'options'],
};

export const knowledgeUpdateSchema = {
  type: 'object',
  properties: {
    updated: { type: 'array', items: { type: 'object', properties: { id: str, ...knowledgeItemSchema.properties, change: str }, required: ['id', 'content', 'scope', 'confidence', 'change'] } },
  },
  required: ['updated'],
};

export const proposalsSchema = {
  type: 'object',
  properties: {
    knowledge_proposals: {
      type: 'array',
      items: { type: 'object', properties: { content: str, scope: str, supportingTaskIds: { type: 'array', items: str } }, required: ['content', 'scope', 'supportingTaskIds'] },
    },
  },
  required: ['knowledge_proposals'],
};

export const proposalConfidenceSchema = {
  type: 'object',
  properties: { proposal_confidences: { type: 'array', items: { type: 'object', properties: { index: { type: 'integer' }, confidence: prob, rationale: str }, required: ['index', 'confidence'] } } },
  required: ['proposal_confidences'],
};

// ---- validators enforcing representation constraints beyond the schema ----

/** user_knowledge: each preference has non-empty content and scope, and a confidence in [0,1]. */
export function validateKnowledgeList(items) {
  const out = items
    .map((k) => ({ ...k, content: String(k.content).trim(), scope: String(k.scope).trim(), confidence: clamp01(k.confidence) }))
    .filter((k) => k.content && k.scope);
  if (!out.length && items.length) throw new Error('every preference needs content and scope');
  return out;
}

/** References into another representation must point at existing ids. */
export function keepKnownIds(list, knownIds, key = 'knowledgeId') {
  const known = new Set(knownIds);
  const seen = new Set();
  return list.filter((x) => known.has(x[key]) && !seen.has(x[key]) && seen.add(x[key]));
}

/** inferred_interests: short, distinct phrases. */
export function validateInterests(list) {
  const seen = new Set();
  const out = list.map((s) => String(s).trim().replace(/\.$/, '')).filter((s) => s && s.length <= 60 && !seen.has(s.toLowerCase()) && seen.add(s.toLowerCase()));
  if (out.length < 3) throw new Error('need at least 3 distinct short interests');
  return out;
}

/** clarification/exploratory questions: distinct non-empty options. */
export function validateQuestion(q) {
  const options = [...new Set(q.options.map((o) => String(o).trim()).filter(Boolean))];
  if (options.length < 3) throw new Error('need at least 3 distinct options');
  if (!q.question.trim()) throw new Error('empty question');
  return { question: q.question.trim(), explanation: q.explanation.trim(), options };
}
