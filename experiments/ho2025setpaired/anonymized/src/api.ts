import type { Book, Exemplar, GenerationSettings, Question, QuestionType, Tone } from './types';

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? res.statusText);
  return data as T;
}

export interface Library {
  books: Book[];
  questionTypes: QuestionType[];
  exemplars: Exemplar[];
  guidelines: string;
}

export const api = {
  library: async (): Promise<Library> => (await fetch('/api/library')).json(),
  selectTypes: (bookId: string, guidelines: string, settings: GenerationSettings) =>
    post<{ selectedTypes: string[] }>('/api/select-types', { bookId, guidelines, settings }),
  generateQuestions: (bookId: string, guidelines: string, settings: GenerationSettings, selectedTypes: string[]) =>
    post<{ questions: Question[] }>('/api/generate-questions', { bookId, guidelines, settings, selectedTypes }),
  modifyQuestion: (bookId: string, questions: Question[], questionId: string, selectedTypes: string[]) =>
    post<{ question: Question }>('/api/modify-question', { bookId, questions, questionId, selectedTypes }),
  retype: (bookId: string, questions: Question[], selectedTypes: string[]) =>
    post<{ questions: Question[] }>('/api/retype', { bookId, questions, selectedTypes }),
  tone: (bookId: string, question: Question) => post<{ tone: Tone }>('/api/tone', { bookId, question }),
  ttsUrl: (text: string, tone: Tone) => `/api/tts?text=${encodeURIComponent(text)}&tone=${tone}`,
};
