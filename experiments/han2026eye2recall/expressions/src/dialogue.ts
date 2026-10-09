// tool_2 compose: user_text_n (+ the assistant turns spoken before it) → dialogue_1.
import type { Turn } from './types';

/** Append turns to the dialogue transcript, dropping empty texts. Returns a new array. */
export function composeDialogue(dialogue: Turn[], ...turns: Turn[]): Turn[] {
  return [...dialogue, ...turns.filter((t) => t.text.trim().length > 0).map((t) => ({ ...t, text: t.text.trim() }))];
}

export function userTurnCount(dialogue: Turn[]): number {
  return dialogue.filter((t) => t.speaker === 'user').length;
}
