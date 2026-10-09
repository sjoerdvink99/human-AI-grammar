// @ts-check
// Typed records for every representation in design.json (named after the identifier).
import { z } from 'zod';

export const TOPICS = ['budget', 'quality', 'style', 'brand', 'sustainability', 'convenience', 'location', 'lifestyle', 'values', 'constraints', 'other'];

/** (user_knowledge: artifact record)* — one item */
export const Knowledge = z.object({
  id: z.string(),
  statement: z.string().min(3).describe('One fact about the user, phrased in third person, e.g. "Prefers second-hand items when possible"'),
  topic: z.enum(TOPICS),
  confidence: z.number().min(0).max(1),
  source: z.enum(['onboarding', 'clarification', 'exploration', 'feedback', 'inference']),
  updatedAt: z.string().optional(),
});

/** Model-produced knowledge (ids/timestamps are assigned by code). */
export const KnowledgeDraft = Knowledge.omit({ id: true, updatedAt: true, source: true });

/** (search_task: instruction record) */
export const SearchTask = z.object({
  query: z.string(),
  itemType: z.string().describe('What kind of item is searched for, e.g. "running shoes", "Italian restaurant"'),
  domain: z.string().describe('Broad domain, e.g. shopping, travel, food, services, media'),
  constraints: z.array(z.string()).describe('Hard requirements stated in the query'),
  criteria: z.array(z.string()).max(6).describe('Short attribute names to compare items on, e.g. "price", "weight"'),
  keywords: z.array(z.string()).max(8).describe('Search engine keywords'),
});

/** (task_histories: artifact record)* — one item */
export const TaskHistory = z.object({
  id: z.string(),
  createdAt: z.string(),
  source: z.enum(['onboarding', 'search']),
  task: SearchTask.partial().extend({ query: z.string() }),
  interests: z.array(z.string()).default([]),
  feedback: z.any().optional(),
});

/** (related_tasks: selection record)* */
export const RelatedTasks = z.object({
  related: z.array(z.object({ taskId: z.string(), similarity: z.number().min(0).max(1), reason: z.string() })),
});

/** (relevant_knowledge: selection record)* */
export const RelevantKnowledge = z.object({
  relevant: z.array(z.object({ knowledgeId: z.string(), reason: z.string() })),
});

/** (inferred_interests: artifact language)* */
export const InferredInterests = z.object({
  interests: z.array(z.string().min(2)).min(1).max(6),
});

/** (question_candidates: selection record)* */
export const QuestionCandidates = z.object({
  candidates: z.array(z.object({
    knowledgeId: z.string().nullable().describe('id of the knowledge item this refers to, or null if it is a new area'),
    attribute: z.string().describe('The uncertain aspect of the user, e.g. "preferred price range"'),
    options: z.array(z.object({ value: z.string(), probability: z.number().min(0).max(1) })).min(2).max(6),
  })).min(1).max(6),
});

/** (question_strategy: instruction record) */
export const QuestionStrategy = z.object({
  format: z.enum(['single_choice', 'multi_choice', 'yes_no', 'open']),
  framing: z.string().describe('How to phrase the question so it is easy and natural to answer'),
  rationale: z.string(),
});

/** (clarification_question | exploratory_question: artifact record) */
export const Question = z.object({
  text: z.string().min(5),
  format: z.enum(['single_choice', 'multi_choice', 'yes_no', 'open']),
  options: z.array(z.string()).max(6),
});

/** (clarification_answer | exploratory_answer: artifact record) */
export const Answer = z.object({
  selected: z.array(z.string()).default([]),
  text: z.string().default(''),
});

/** model output for knowledge updates (user_knowledge_n → user_knowledge_n+1) */
export const KnowledgeUpdate = z.object({
  updated: z.array(z.object({ id: z.string(), statement: z.string(), topic: z.enum(TOPICS), confidence: z.number().min(0).max(1) })),
  removed: z.array(z.string()).default([]),
  added: z.array(KnowledgeDraft).default([]),
});

/** (search_feedback: evaluation record) */
export const SearchFeedback = z.object({
  overall: z.number().int().min(1).max(5),
  comment: z.string().default(''),
  itemRatings: z.record(z.string(), z.enum(['up', 'down'])).default({}),
});

/** (knowledge_proposals: artifact record)* */
export const KnowledgeProposals = z.object({ proposals: z.array(KnowledgeDraft).max(6) });

/** (proposal_confidences: evaluation numeric)* */
export const ProposalConfidences = z.object({
  confidences: z.array(z.object({ index: z.number().int().min(0), confidence: z.number().min(0).max(1), reason: z.string() })),
});
