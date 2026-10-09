/**
 * API server. One endpoint per model operation in the design; each endpoint
 * composes the prompt ([tool compose]/[tool extract]), calls the model
 * through `callModel`, and validates the generative output.
 */
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { callModel } from './model.ts';
import * as P from './prompts.ts';
import * as V from './validate.ts';

const app = express();
app.use(express.json({ limit: '2mb' }));

const str = (v: unknown, name: string): string => {
  if (typeof v !== 'string' || !v.trim()) throw new V.ValidationError(`"${name}" is required`);
  return v;
};

const arrOf = (schemaKey: string) => ({
  type: 'object',
  properties: { [schemaKey]: { type: 'array', items: { type: 'string' } } },
  required: [schemaKey],
});
const strOf = (schemaKey: string) => ({
  type: 'object',
  properties: { [schemaKey]: { type: 'string' } },
  required: [schemaKey],
});

type Handler = (body: Record<string, unknown>) => Promise<unknown>;
const route = (name: string, handler: Handler) =>
  app.post(`/api/${name}`, async (req, res) => {
    const t0 = Date.now();
    try {
      const out = await handler(req.body ?? {});
      console.log(`[api] ${name} ok in ${Date.now() - t0}ms`);
      res.json(out);
    } catch (e) {
      console.error(`[api] ${name} failed:`, (e as Error).message);
      res.status(e instanceof V.ValidationError ? 422 : 500).json({ error: (e as Error).message });
    }
  });

// Process 2: [tool extract] -> [model_1 generate]~  (prompt_1 -> response_1)
route('prompt', async (b) => {
  const prompt = P.composePrompt(str(b.text, 'text'));
  const response = V.validateText(await callModel({ role: 'model_1', prompt }));
  return { prompt, response };
});

// Process 3: [tool compose] -> [model_1 generate]~  (explanation_prompt_1 -> explanation_1)
route('explain', async (b) => {
  const prompt = P.composeExplanationPrompt(str(b.text, 'text'));
  return { text: V.validateText(await callModel({ role: 'model_1', prompt })) };
});

// Process 11: [tool compose] -> [model_1 generate]~  (extracted_content_prompt_1 -> extracted_content_explanation_1)
route('explain-extracted', async (b) => {
  const prompt = P.composeExtractedContentPrompt(str(b.text, 'text'));
  return { text: V.validateText(await callModel({ role: 'model_1', prompt })) };
});

// Process 4: [tool compose] -> [model_2 generate]~  (question_prompt_1 -> questions_1*)
route('questions', async (b) => {
  const prompt = P.composeQuestionPrompt(str(b.text, 'text'));
  const questions = await V.withRetry(async () =>
    V.validateQuestions(await callModel({ role: 'model_2', prompt, schema: arrOf('questions') })),
  );
  return { questions };
});

// Process 5: [tool compose] -> [model_2 generate]~  (subtopic_prompt_1 -> subtopics_1*)
route('subtopics', async (b) => {
  const prompt = P.composeSubtopicPrompt(str(b.text, 'text'));
  const subtopics = await V.withRetry(async () =>
    V.validateSubtopics(await callModel({ role: 'model_2', prompt, schema: arrOf('subtopics') })),
  );
  return { subtopics };
});

// Process 6: [human specify] -> [model_1 generate]~  (followup_prompt_1 -> followup_response_1)
route('followup', async (b) => {
  const history = (Array.isArray(b.history) ? b.history : []) as P.Turn[];
  const prompt = P.composeFollowupPrompt(history, str(b.followup, 'followup'));
  return { response: V.validateText(await callModel({ role: 'model_1', prompt })) };
});

// Process 7: [tool compose] -> [model_2 generate]~  (abstraction_prompts_1* -> line_summaries_1*, summary_1, keywords_1*)
route('abstractions', async (b) => {
  const response = str(b.response, 'response');
  const prompts = P.composeAbstractionPrompts(response);
  const [lineSummaries, summary, keywords] = await Promise.all([
    V.withRetry(async () =>
      V.validateLineSummaries(
        await callModel({ role: 'model_2', prompt: prompts.lineSummaries, schema: arrOf('line_summaries') }),
        prompts.paragraphs.length,
      ),
    ),
    V.withRetry(async () =>
      V.validateSummary(await callModel({ role: 'model_2', prompt: prompts.summary, schema: strOf('summary') })),
    ),
    V.withRetry(async () =>
      V.validateKeywords(await callModel({ role: 'model_2', prompt: prompts.keywords, schema: arrOf('keywords') })),
    ),
  ]);
  return { paragraphs: prompts.paragraphs, lineSummaries, summary, keywords };
});

// Process 14: (canvas_texts_1*) -> [model_2 generate]~ -> (canvas_topic_1)
route('canvas-topic', async (b) => {
  const texts = (Array.isArray(b.texts) ? b.texts : []).filter((t): t is string => typeof t === 'string' && !!t.trim());
  if (!texts.length) throw new V.ValidationError('Canvas has no text');
  const prompt = P.composeCanvasTopicPrompt(texts);
  const topic = await V.withRetry(async () =>
    V.validateTopic(await callModel({ role: 'model_2', prompt, schema: strOf('topic') })),
  );
  return { topic };
});

// Process 15: (dive_subtopic_prompt_1) -> [model_2 generate]~ -> (dive_subtopics_1*)
route('dive-subtopics', async (b) => {
  const prompt = P.composeDiveSubtopicPrompt(str(b.topic, 'topic'));
  const subtopics = await V.withRetry(async () =>
    V.validateSubtopics(await callModel({ role: 'model_2', prompt, schema: arrOf('subtopics') })),
  );
  return { subtopics };
});

// Process 17: (hierarchy_subtopic_prompt_1) -> [model_2 generate]~ -> (generated_topic_1)
route('hierarchy-subtopic', async (b) => {
  const existing = (Array.isArray(b.existing) ? b.existing : []).filter((t): t is string => typeof t === 'string');
  const ancestors = (Array.isArray(b.ancestors) ? b.ancestors : []).filter((t): t is string => typeof t === 'string');
  const prompt = P.composeHierarchySubtopicPrompt(str(b.parentTopic, 'parentTopic'), existing, ancestors);
  const topic = await V.withRetry(async () => {
    const t = V.validateTopic(await callModel({ role: 'model_2', prompt, schema: strOf('topic') }));
    if (existing.some((e) => e.toLowerCase() === t.toLowerCase())) throw new V.ValidationError('Duplicate subtopic');
    return t;
  });
  return { topic };
});

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
  app.use(express.static(dist));
  app.get(/.*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`[api] listening on http://localhost:${port}`));
