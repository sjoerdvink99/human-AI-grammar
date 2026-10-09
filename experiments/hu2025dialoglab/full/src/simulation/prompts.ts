// tool_2 (rule-based orchestrator): prompt composition. Each prompt is built only from
// the representations in the preceding state of the design.
import { describeParticipant } from '../authoring/compose';
import type {
  ConversationDesign,
  ImpromptuContext,
  InterventionIntent,
  Participant,
  TranscriptEntry,
} from '../types';
import { INTENT_LABELS } from '../types';

const HISTORY_LIMIT = 24;

export function formatHistory(transcript: TranscriptEntry[], limit = HISTORY_LIMIT): string {
  const spoken = transcript.filter((e) => e.kind !== 'system');
  const recent = spoken.slice(-limit);
  if (recent.length === 0) return '(the conversation has not started yet)';
  return recent.map((e) => `${e.speakerName}: ${e.text}`).join('\n');
}

function snippetPrompt(design: ConversationDesign, snippetId: string | undefined): string {
  return design.prompts.find((p) => p.snippetId === snippetId)?.prompt ?? '(no segment settings)';
}

const VERBOSITY_LIMIT: Record<Participant['verbosity'], string> = {
  brief: 'one short sentence',
  normal: 'one or two sentences',
  elaborate: 'at most four sentences',
};

/** [tool_2 compose] conversation_design + transcript → turn_prompt */
export function composeTurnPrompt(
  design: ConversationDesign,
  transcript: TranscriptEntry[],
  speaker: Participant,
  snippetId: string,
  turnInSnippet: number,
  turnsInSnippet: number,
): string {
  const phase =
    turnInSnippet === 0
      ? 'This is the first turn of the segment: open the topic.'
      : turnInSnippet >= turnsInSnippet - 1
        ? 'This is the last turn of the segment: start wrapping this topic up.'
        : `Turn ${turnInSnippet + 1} of about ${turnsInSnippet} in this segment.`;
  return [
    `You are role-playing ${speaker.name} in a multi-party conversation.`,
    `Your persona: ${describeParticipant(speaker)}`,
    '',
    '## Segment design',
    snippetPrompt(design, snippetId),
    '',
    '## Conversation so far',
    formatHistory(transcript),
    '',
    '## Interaction rules',
    `- ${phase}`,
    `- Respond to what was just said where natural; you may address others by name, but never address yourself (${speaker.name}).`,
    `- Speak in ${VERBOSITY_LIMIT[speaker.verbosity]}, as spoken dialogue.`,
    `- Output only ${speaker.name}'s words: no name prefix, no quotes, no stage directions.`,
  ].join('\n');
}

const INTENT_GUIDE: Record<InterventionIntent, string> = {
  topic_shift: 'steer the conversation to a different but related topic',
  question: 'ask the group a pointed question',
  agree: 'agree with and build on the last point',
  disagree: 'politely challenge or disagree with the last point',
  joke: 'make a light, friendly joke that fits the moment',
  summarize: 'briefly summarize the discussion so far and invite a next step',
};

/** [tool_2 compose] conversation_design + transcript + intervention_intent → intervention_prompt */
export function composeInterventionPrompt(
  design: ConversationDesign,
  transcript: TranscriptEntry[],
  human: Participant,
  intent: InterventionIntent,
  snippetId: string | undefined,
  count = 3,
): string {
  return [
    `Write ${count} alternative interjections that ${human.name}, the human participant, could say next.`,
    `Intent: ${INTENT_LABELS[intent]} — ${INTENT_GUIDE[intent]}.`,
    `Persona of ${human.name}: ${human.persona || 'an ordinary participant'}.`,
    '',
    '## Current segment',
    snippetPrompt(design, snippetId),
    '',
    '## Conversation so far',
    formatHistory(transcript),
    '',
    `Each interjection is one or two spoken sentences, distinct in wording and angle, with no name prefix.`,
    `Return JSON only: {"candidates": ["...", "...", "..."]}`,
  ].join('\n');
}

/** [tool_2 compose] conversation_design + transcript + impromptu_context → impromptu_prompt */
export function composeImpromptuPrompt(
  design: ConversationDesign,
  transcript: TranscriptEntry[],
  speaker: Participant,
  ctx: ImpromptuContext,
): string {
  const step = ctx.totalTurns - ctx.remainingTurns + 1;
  return [
    `You are role-playing ${speaker.name} in a multi-party conversation.`,
    `Your persona: ${describeParticipant(speaker)}`,
    '',
    '## Unscripted moment',
    `The human participant just interjected (${INTENT_LABELS[ctx.intent].toLowerCase()}): "${ctx.triggerText}"`,
    `The planned agenda is paused. This is reaction ${step} of ${ctx.totalTurns} to that interjection.`,
    step === ctx.totalTurns ? 'As the last reaction, gently bridge back toward the planned topic.' : 'React to the interjection and to what others said about it.',
    '',
    '## Conversation so far',
    formatHistory(transcript),
    '',
    `Speak in ${VERBOSITY_LIMIT[speaker.verbosity]}. Output only ${speaker.name}'s words: no name prefix, no quotes, no stage directions.`,
  ].join('\n');
}

/** [tool_2 compose] conversation_design + transcript + autonomy_rules + intervention_type → autonomous_prompt */
export function composeAutonomousPrompt(
  design: ConversationDesign,
  transcript: TranscriptEntry[],
  human: Participant,
  type: InterventionIntent,
  snippetId: string | undefined,
): string {
  return [
    `You are role-playing ${human.name}, the (simulated) human participant in a multi-party conversation with AI agents.`,
    `Persona: ${human.persona || 'an ordinary participant'}.`,
    `You spontaneously interject now. Your intent: ${INTENT_LABELS[type]} — ${INTENT_GUIDE[type]}.`,
    '',
    '## Current segment',
    snippetPrompt(design, snippetId),
    '',
    '## Conversation so far',
    formatHistory(transcript),
    '',
    `Say one or two natural spoken sentences. Output only ${human.name}'s words: no name prefix, no quotes.`,
  ].join('\n');
}
