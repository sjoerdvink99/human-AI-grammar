import express from 'express';
import { join } from 'node:path';
import { BOOKS } from './data/books.js';
import { DEFAULT_GUIDELINES, EXEMPLARS, QUESTION_TYPES } from './data/library.js';
import { composeGenerationRequest, composeModifyRequest, composeRetypeRequest } from './compose.js';
import { generateQuestions, modifyQuestion, retypeQuestions, selectQuestionTypes, selectTone } from './operations.js';
import { synthesize } from './tts.js';
import { TONES, type GenerationSettings, type Question, type Tone } from '../src/types.js';

const app = express();
app.use(express.json({ limit: '2mb' }));

const bookById = (id: string) => {
  const b = BOOKS.find((x) => x.id === id);
  if (!b) throw new Error(`Unknown book ${id}`);
  return b;
};

function clampSettings(s: Partial<GenerationSettings>): GenerationSettings {
  return {
    childAge: Math.min(10, Math.max(2, Math.round(Number(s.childAge) || 5))),
    numQuestions: Math.min(10, Math.max(1, Math.round(Number(s.numQuestions) || 4))),
    focus: String(s.focus ?? '').slice(0, 300),
  };
}

const wrap =
  (fn: (req: express.Request) => Promise<unknown>) => async (req: express.Request, res: express.Response) => {
    try {
      res.json(await fn(req));
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: (e as Error).message });
    }
  };

/** r1*, r2*, r3*, r4: initial libraries. */
app.get('/api/library', (_req, res) => {
  res.json({ books: BOOKS, questionTypes: QUESTION_TYPES, exemplars: EXEMPLARS, guidelines: DEFAULT_GUIDELINES });
});

/** P1: [tool_1 compose] r7 → [model select] r8*. */
app.post('/api/select-types', wrap(async (req) => {
  const r7 = composeGenerationRequest(bookById(req.body.bookId), QUESTION_TYPES, EXEMPLARS, String(req.body.guidelines ?? DEFAULT_GUIDELINES), clampSettings(req.body.settings ?? {}));
  return { selectedTypes: await selectQuestionTypes(r7) };
}));

/** P1: [model generate]~ r9* from r7 + r8*. */
app.post('/api/generate-questions', wrap(async (req) => {
  const r7 = composeGenerationRequest(bookById(req.body.bookId), QUESTION_TYPES, EXEMPLARS, String(req.body.guidelines ?? DEFAULT_GUIDELINES), clampSettings(req.body.settings ?? {}));
  const types = (req.body.selectedTypes as string[]).filter((t) => QUESTION_TYPES.some((q) => q.id === t));
  if (!types.length) throw new Error('No valid question types selected');
  return { questions: await generateQuestions(r7, types) };
}));

/** P3: [tool_1 compose] r12 → [model modify]~ one question. */
app.post('/api/modify-question', wrap(async (req) => {
  const r12 = composeModifyRequest(bookById(req.body.bookId), req.body.questions as Question[], String(req.body.questionId), req.body.selectedTypes as string[], QUESTION_TYPES);
  return { question: await modifyQuestion(r12) };
}));

/** P4: [tool_1 compose] r13 → [model modify]~ whole set. */
app.post('/api/retype', wrap(async (req) => {
  const types = (req.body.selectedTypes as string[]).filter((t) => QUESTION_TYPES.some((q) => q.id === t));
  if (!types.length) throw new Error('Select at least one question type');
  const r13 = composeRetypeRequest(bookById(req.body.bookId), req.body.questions as Question[], types, QUESTION_TYPES);
  return { questions: await retypeQuestions(r13) };
}));

/** P7: [model select] r17 tone for r16. */
app.post('/api/tone', wrap(async (req) => {
  const book = bookById(req.body.bookId);
  const q = req.body.question as Question;
  return { tone: await selectTone(q, book.pages[q.page]?.text ?? '') };
}));

/** P7: [tool_2 translate] r18 speech audio. */
app.get('/api/tts', async (req, res) => {
  const text = String(req.query.text ?? '').slice(0, 500);
  const tone = (TONES as readonly string[]).includes(String(req.query.tone)) ? (req.query.tone as Tone) : 'cheerful';
  try {
    const wav = await synthesize(text, tone);
    res.type('audio/wav').send(wav);
  } catch (e) {
    res.status(503).json({ error: `TTS unavailable: ${(e as Error).message}` });
  }
});

if (process.env.NODE_ENV === 'production') {
  const dist = join(process.cwd(), 'dist');
  app.use(express.static(dist));
  app.get('*', (_req, res) => res.sendFile(join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`API on http://localhost:${port}`));
