// tool_2 compose: deterministic construction of the four instruction records
// (summary_prompt_1, question_prompt_1, followup_prompt_1, closing_prompt_1).
// Each function takes only the representations present in the state before its step.

import type { PromptRecord, Turn } from '../src/types.js';

const ROLE =
  'You are a warm, curious conversation partner who talks with a person about a photo they have just looked at. ' +
  'Everything you write will be read aloud by a speech synthesizer.';

const SPOKEN = [
  'Write plain spoken sentences: no markdown, lists, emoji, headings or stage directions.',
  'Address the person directly as "you".',
  'Do not mention eye tracking, heatmaps, colors of the overlay, or technical details; talk about the content of the photo.',
];

const PHOTO = { label: 'photo', description: 'The photo the person looked at.' };
const HEATMAP = {
  label: 'heatmap',
  description:
    'The same photo with a gaze heatmap overlay: warm colors (yellow to red) mark where the person looked longest, blue marks brief glances, uncovered areas were not looked at.',
};

/** summary_prompt_1 ← photo_1 + heatmap_1 */
export function composeSummaryPrompt(): PromptRecord {
  return {
    kind: 'summary',
    role: ROLE,
    task: 'Tell the person, in a friendly way, what they seemed most drawn to in the photo, based on where they looked longest.',
    constraints: [...SPOKEN, 'Two or three short sentences, at most 60 words.', 'Do not ask a question yet.'],
    images: [PHOTO, HEATMAP],
    output: 'Only the spoken summary text.',
  };
}

/** question_prompt_1 ← photo_1 + heatmap_1 */
export function composeQuestionPrompt(): PromptRecord {
  return {
    kind: 'question',
    role: ROLE,
    task: 'Ask the person one open question about the part of the photo they looked at most, inviting them to share a memory, a feeling or an opinion about it.',
    constraints: [...SPOKEN, 'Exactly one question, one sentence, at most 30 words, ending with a question mark.'],
    images: [PHOTO, HEATMAP],
    output: 'Only the spoken question.',
  };
}

/** followup_prompt_1 ← dialogue_1 + photo_1 + heatmap_1 */
export function composeFollowupPrompt(dialogue: Turn[]): PromptRecord {
  return {
    kind: 'followup',
    role: ROLE,
    task: "Respond to the person's latest answer in the dialogue: briefly acknowledge what they said, then ask one follow-up question that builds on it and stays connected to the photo and what they looked at.",
    constraints: [
      ...SPOKEN,
      'One or two sentences of response followed by exactly one question; at most 50 words in total; end with a question mark.',
      'Do not repeat a question that was already asked in the dialogue.',
    ],
    images: [PHOTO, HEATMAP],
    dialogue,
    output: 'Only the spoken reply.',
  };
}

/** closing_prompt_1 ← dialogue_1 + photo_1 */
export function composeClosingPrompt(dialogue: Turn[]): PromptRecord {
  return {
    kind: 'closing',
    role: ROLE,
    task: 'Close the conversation about this photo: thank the person, reflect one thing they shared in the dialogue, and say you will move on to the next photo.',
    constraints: [...SPOKEN, 'Two sentences, at most 40 words.', 'Do not ask a question.'],
    images: [PHOTO],
    dialogue,
    output: 'Only the spoken closing text.',
  };
}

export function composePrompt(kind: PromptRecord['kind'], dialogue: Turn[] = []): PromptRecord {
  switch (kind) {
    case 'summary':
      return composeSummaryPrompt();
    case 'question':
      return composeQuestionPrompt();
    case 'followup':
      return composeFollowupPrompt(dialogue);
    case 'closing':
      return composeClosingPrompt(dialogue);
  }
}

/** Render an instruction record as model input text, with image file paths substituted per label. */
export function renderPrompt(record: PromptRecord, imagePaths: Record<string, string>): string {
  const lines: string[] = [record.role, ''];
  lines.push('Images (open each one with the Read tool before answering):');
  for (const img of record.images) {
    const p = imagePaths[img.label];
    if (!p) throw new Error(`missing image for ${img.label}`);
    lines.push(`- ${img.label}: ${p} — ${img.description}`);
  }
  if (record.dialogue) {
    lines.push('', 'Dialogue so far:');
    if (record.dialogue.length === 0) lines.push('(empty)');
    for (const t of record.dialogue) lines.push(`${t.speaker === 'assistant' ? 'You' : 'Person'}: ${t.text}`);
  }
  lines.push('', `Task: ${record.task}`, '', 'Constraints:');
  for (const c of record.constraints) lines.push(`- ${c}`);
  lines.push('', `Output: ${record.output} Do not include any preamble or commentary.`);
  return lines.join('\n');
}

/** Validate model_1 output for a prompt kind. Returns cleaned text or throws. */
export function validateOutput(kind: PromptRecord['kind'], raw: string): string {
  let text = raw.trim().replace(/^["“]|["”]$/g, '').replace(/[*#_`]/g, '').replace(/\s+/g, ' ').trim();
  if (!text) throw new Error('empty output');
  const words = text.split(' ').length;
  const maxWords = { summary: 80, question: 40, followup: 70, closing: 60 }[kind];
  if (words > maxWords) throw new Error(`output too long (${words} words)`);
  if ((kind === 'question' || kind === 'followup') && !text.includes('?')) throw new Error('output has no question');
  return text;
}
