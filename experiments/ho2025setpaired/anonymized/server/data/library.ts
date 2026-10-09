import type { Exemplar, QuestionType } from '../../src/types.js';

/** r2_1: question-type definitions. */
export const QUESTION_TYPES: QuestionType[] = [
  { id: 'character', name: 'Character', description: 'Who is in the story, what they are like.' },
  { id: 'setting', name: 'Setting', description: 'Where or when the story happens.' },
  { id: 'action', name: 'Action', description: 'What a character did.' },
  { id: 'feeling', name: 'Feeling', description: 'How a character feels and why.' },
  { id: 'causal', name: 'Cause & effect', description: 'Why something happened, or what it led to.' },
  { id: 'prediction', name: 'Prediction', description: 'What might happen next.' },
  { id: 'vocabulary', name: 'Vocabulary', description: 'What a word from the page means.' },
];

/** r3_1: exemplar questions (few-shot examples). */
export const EXEMPLARS: Exemplar[] = [
  {
    type: 'feeling',
    passage: 'Sam dropped his ice cream on the sidewalk. His lip wobbled.',
    question: 'How do you think Sam feels right now?',
    choices: ['Sad', 'Sleepy', 'Proud'],
    answer: 'Sad',
  },
  {
    type: 'causal',
    passage: 'The wind blew so hard that the kite string snapped.',
    question: 'Why did the kite string snap?',
    choices: ['The wind was very strong', 'A bird bit it', 'It was raining'],
    answer: 'The wind was very strong',
  },
  {
    type: 'prediction',
    passage: 'The puppy saw a big puddle and wagged its tail.',
    question: 'What do you think the puppy will do next?',
    choices: ['Jump in the puddle', 'Go to sleep', 'Read a book'],
    answer: 'Jump in the puddle',
  },
];

/** r4_1: default generation guidelines (editable by the parent). */
export const DEFAULT_GUIDELINES = `Write short, warm questions a parent could ask a young child while reading aloud.
- Use simple words and at most 15 words per question.
- Each question must be answerable from the page it belongs to (or, for predictions, reasonably guessed from it).
- Give exactly three short answer choices; exactly one is the best answer.
- Spread the questions across the book; do not put two questions on the same page unless there are more questions than pages.
- Never include anything scary, violent, or unkind.`;
