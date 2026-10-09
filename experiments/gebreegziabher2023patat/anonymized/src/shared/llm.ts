import type { EmbeddingAspect, LlmMode } from '../core/types';

export type { EmbeddingAspect, LlmMode };

/** Fixed axes for each r22 aspect; model_2 scores every row on these. */
export const AXES: Record<EmbeddingAspect, string[]> = {
  tone: ['positive / satisfied', 'negative / dissatisfied', 'angry', 'anxious or worried', 'polite', 'urgent', 'sarcastic', 'neutral / matter-of-fact'],
  intent: ['asks a question', 'complains', 'praises', 'requests an action', 'makes a suggestion', 'reports information', 'wants to cancel or leave', 'other'],
  topic: ['money, payments, billing', 'delivery, shipping, logistics', 'software, bugs, technical issues', 'account, login, access', 'product quality', 'customer service', 'pricing or plans', 'other'],
};

export const BATCH = { translate: 25, assign: 20 };
