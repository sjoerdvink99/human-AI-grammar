// [tool_3 compose]: deterministic consolidation of a finished feedback round into historical_context.
import type { HistoricalContext, Plan } from '../shared/types.ts';

export interface RoundInput {
  question: string;
  defectiveSpec: string;
  intent: string;
  previous?: HistoricalContext | null;
  plans: Plan[];
  summaries: string[];
  selectedSpec: string;
  feedbackIntent: string;
}

export function composeHistoricalContext(r: RoundInput): HistoricalContext {
  const base: HistoricalContext = r.previous
    ? structuredClone(r.previous)
    : { question: r.question, defectiveSpec: r.defectiveSpec, intent: r.intent, rounds: [] };
  base.rounds.push({
    round: base.rounds.length + 1,
    plans: r.plans,
    summaries: r.summaries,
    selectedSpec: r.selectedSpec,
    feedbackIntent: r.feedbackIntent.trim(),
  });
  return base;
}

/** Text rendering of the context for model prompts and retrieval queries. */
export function historyToText(h: HistoricalContext): string {
  const rounds = h.rounds.map((r) => [
    `## Round ${r.round}`,
    `Plans tried: ${r.plans.map((p) => p.title).join('; ')}`,
    `Knowledge learned:\n${r.summaries.map((s, i) => `  (${i + 1}) ${s}`).join('\n')}`,
    `Spec the user selected:\n${r.selectedSpec}`,
    `User feedback on that spec: ${r.feedbackIntent}`,
  ].join('\n'));
  return [
    `# Original debugging question\n${h.question}`,
    `# Original defective spec\n${h.defectiveSpec}`,
    `# Original intended result\n${h.intent}`,
    ...rounds,
    `# Current goal\nProduce a revised spec starting from the LAST selected spec that addresses the LAST feedback while keeping the original intent.`,
  ].join('\n\n');
}
