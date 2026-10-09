// Shared types. Each type is named after the design identifier it implements.

/** One page of a storybook: text + a scene description rendered as an illustration. */
export interface Page {
  text: string;
  /** Scene spec rendered to SVG on the client (sky colour, ground colour, emoji actors). */
  scene: { sky: string; ground: string; actors: string[] };
}

/** r1 (collection) / r5 (selected): artifact multimodal — a storybook. */
export interface Book {
  id: string;
  title: string;
  ageRange: string;
  pages: Page[];
}

/** r2: artifact record — a question-type definition. */
export interface QuestionType {
  id: string;
  name: string;
  description: string;
}

/** r3: artifact record — an exemplar question used as a few-shot example. */
export interface Exemplar {
  type: string;
  passage: string;
  question: string;
  choices: string[];
  answer: string;
}

/** r6: instruction record — parent's generation settings. */
export interface GenerationSettings {
  childAge: number;
  numQuestions: number;
  focus: string;
}

/** r7: instruction record — composed request sent to the model. */
export interface GenerationRequest {
  book: Book;
  guidelines: string; // r4
  questionTypes: QuestionType[]; // r2
  exemplars: Exemplar[]; // r3
  settings: GenerationSettings; // r6
}

/** r9 item: artifact record — a comprehension question anchored to a page. */
export interface Question {
  id: string;
  page: number; // 0-based page index
  type: string; // QuestionType id, must be in r8
  question: string;
  choices: string[]; // exactly 3
  answer: string; // one of choices
}

/** r12: instruction record — request to regenerate one question. */
export interface ModifyRequest {
  book: Book;
  question: Question;
  selectedTypes: string[]; // r8
  questionTypes: QuestionType[];
  otherQuestions: Question[];
}

/** r13: instruction record — request to revise the set to a new type selection. */
export interface RetypeRequest {
  book: Book;
  questions: Question[];
  selectedTypes: string[]; // r8_2
  questionTypes: QuestionType[];
}

/** r14: instruction categorical — reading mode. */
export type ReadingMode = 'ai_led' | 'parent_led';

/** r15: instruction record — session plan. */
export interface PlanSlot {
  questionId: string;
  page: number;
  enabled: boolean;
}
export interface SessionPlan {
  mode: ReadingMode;
  slots: PlanSlot[];
}

/** r17: selection categorical — voice tone. */
export const TONES = ['cheerful', 'curious', 'gentle', 'excited', 'calm'] as const;
export type Tone = (typeof TONES)[number];

/** r20: instruction categorical — child's response. */
export type ChildAnswer = { kind: 'choice'; choice: string } | { kind: 'again' };
