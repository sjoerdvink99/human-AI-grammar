// HTTP API. One endpoint per transformation; each takes the representations of the preceding state.
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as tools from './tools.js';
import * as models from './models.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function createApp() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));
  app.use(express.static(path.join(__dirname, '..', 'public')));

  const route = (url, handler) => app.post(url, async (req, res) => {
    try { res.json(await handler(req.body || {})); } catch (e) {
      console.error(`[${url}]`, e.message);
      res.status(400).json({ error: e.message });
    }
  });

  const str = (v, name, max = 20000) => {
    if (typeof v !== 'string' || !v.trim()) throw new Error(`${name} is required`);
    return v.slice(0, max);
  };

  // ---- Process 1 ----
  route('/api/p1/extract-interests', ({ r1 }) => ({ r1: tools.validateProfile(r1), r2: tools.extractInterests(r1) }));      // tool_1 extract
  route('/api/p1/extract-queries', ({ r2 }) => ({ r3: tools.extractQueries(r2) }));                                       // tool_1 extract
  route('/api/p1/execute-search', async ({ r3 }) => ({ r4: await tools.executeSearch(r3) }));                             // tool_2 execute
  route('/api/p1/compose', ({ r4, r1 }) => ({ r5: tools.composeStorySpec(r4, r1) }));                                     // tool_1 compose
  route('/api/p1/generate-story', async ({ r5 }) => ({ r6: await models.generateStory(r5) }));                            // model_1 generate~
  route('/api/p1/expand-prompt', async ({ r6 }) => ({ r7: await models.expandIllustrationPrompt(str(r6, 'r6')) }));       // model_1 expand~
  route('/api/p1/generate-illustration', async ({ r7 }) => ({ r8: await models.generateIllustration(str(r7, 'r7')) }));   // model_2 generate~

  // ---- Process 2 ----
  route('/api/p2/modify-illustration', async ({ r8, r9 }) => ({                                                          // model_2 modify~
    r8: await models.modifyIllustration({ r8: str(r8, 'r8', 80000), r9: str(r9, 'r9', 500) }),
  }));

  // ---- Process 3 ----
  route('/api/p3/select-question', ({ r6, askedIds, topics, maxQuestions }) =>                                           // tool_1 select
    tools.selectQuestion({ r6: str(r6, 'r6'), askedIds: askedIds || [], topics: topics || [], maxQuestions: maxQuestions || 4 }) || { done: true });
  route('/api/p3/feedback', async ({ r6, r8, r10, r11 }) => ({                                                             // model_1 generate~
    r12: await models.generateFeedback({ r6: str(r6, 'r6'), r8, r10, r11: str(r11, 'r11', 2000) }),
  }));
  route('/api/p3/report', async ({ r6, r8, rounds, reader }) => ({                                                         // model_1 generate~
    r13: await models.generateReport({ r6: str(r6, 'r6'), r8, rounds: Array.isArray(rounds) ? rounds : [], reader }),
  }));

  // ---- Process 4 ----
  route('/api/p4/answer', async ({ r13, r14 }) => ({                                                                       // model_1 generate~
    r15: await models.answerFollowUp({ r13: str(r13, 'r13'), r14: str(r14, 'r14', 1000) }),
  }));

  return app;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000);
  createApp().listen(port, () => console.log(`Storybook running at http://localhost:${port}`));
}
