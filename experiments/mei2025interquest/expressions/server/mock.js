// @ts-check
// Deterministic mock provider (MODEL_PROVIDER=mock) for tests and offline demos.
import { setMockHandler } from './model.js';

/** @param {string} role @param {string} op @param {any} input */
export function mockModel(role, op, input) {
  const k = input?.knowledge ?? [];
  switch (op) {
    case 'translate':
      return { query: input.query, itemType: input.query, domain: 'shopping', constraints: [], criteria: ['price', 'durability'], keywords: input.query.split(/\s+/).slice(0, 5) };
    case 'match':
      return { related: (input.pool ?? []).slice(0, 2).map((/** @type {any} */ h) => ({ taskId: h.id, similarity: 0.6, reason: 'mock' })) };
    case 'select':
      if (input.relatedTasks) return { relevant: k.slice(0, 2).map((/** @type {any} */ x) => ({ knowledgeId: x.id, reason: 'mock' })) };
      return { candidates: [
        { knowledgeId: k[0]?.id ?? null, attribute: 'price range', options: [{ value: 'low', probability: 0.9 }, { value: 'high', probability: 0.1 }] },
        { knowledgeId: null, attribute: 'colour', options: [{ value: 'dark', probability: 0.5 }, { value: 'bright', probability: 0.5 }] },
      ] };
    case 'generate':
      if (input.taskHistories) return { knowledge: [
        { statement: 'Prefers best value for money', topic: 'budget', confidence: 0.8 },
        { statement: 'Cares about durability', topic: 'quality', confidence: 0.8 },
      ] };
      if (input.relevantKnowledge) return { interests: ['long warranty', 'recycled materials'] };
      if (input.entry) return { proposals: [
        { statement: 'Likes well-reviewed items', topic: 'quality', confidence: 0.8 },
        { statement: 'Avoids bright colours', topic: 'style', confidence: 0.4 },
      ] };
      return { text: 'Which colour do you prefer?', format: 'single_choice', options: ['Dark', 'Bright'] };
    case 'evaluate':
      if (input.proposals) return { confidences: input.proposals.map((/** @type {any} */ _p, /** @type {number} */ i) => ({ index: i, confidence: i === 0 ? 0.85 : 0.3, reason: 'mock' })) };
      return { format: 'single_choice', framing: 'short', rationale: 'mock' };
    case 'modify':
      return { updated: k.slice(0, 1).map((/** @type {any} */ x) => ({ ...x, confidence: 0.95 })), removed: [], added: [] };
    case 'expand':
      return { updated: [], removed: [], added: [{ statement: `Answered: ${input.answer?.text || input.answer?.selected?.join(', ')}`, topic: 'other', confidence: 0.9 }] };
    default:
      throw new Error(`mock: unknown op ${op}`);
  }
}

export function installMockIfRequested() {
  if (process.env.MODEL_PROVIDER === 'mock') setMockHandler(mockModel);
}
