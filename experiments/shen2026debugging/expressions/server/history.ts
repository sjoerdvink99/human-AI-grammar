// tool_3 compose: fold the latest round into historical_context_1 (instruction record).
import type { HistoricalContext } from '../shared/types.js';

export interface ComposeInput {
  /** existing context (process 4), or null when composing for the first time (process 3) */
  history: HistoricalContext | null;
  question: string;
  intent: string;
  /** selected_spec_1 / revised_spec_1 */
  spec: string;
  /** feedback_intent_2 / feedback_intent_4 */
  feedbackIntent: string;
}

export function composeHistory(input: ComposeInput): HistoricalContext {
  if (!input.spec.trim()) throw new Error('spec is required');
  if (!input.feedbackIntent.trim()) throw new Error('feedbackIntent is required');
  const base: HistoricalContext = input.history ?? { question: input.question, intent: input.intent, rounds: [] };
  return {
    question: base.question,
    intent: base.intent,
    rounds: [
      ...base.rounds,
      { round: base.rounds.length + 1, spec: input.spec, feedbackIntent: input.feedbackIntent.trim() },
    ],
  };
}
