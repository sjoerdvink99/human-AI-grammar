import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { getState, reset, update } from './store.ts';
import { decomposeRubric, extractEvidence } from './processes/mapRubric.ts';
import { benchmark } from './processes/benchmark.ts';
import { compareEssays } from './processes/compare.ts';
import { generateFeedbackDrafts, retrievePassages } from './processes/feedback.ts';
import { parseRubric } from '../shared/rubricParse.ts';
import { editSimilarity, splitSentences } from '../shared/similarity.ts';
import type { Essay, FeedbackRequest } from '../shared/types.ts';

const app = express();
app.use(express.json({ limit: '20mb' }));

const wrap =
  (fn: (req: express.Request, res: express.Response) => Promise<unknown>) => (req: express.Request, res: express.Response) =>
    fn(req, res).catch((e) => {
      console.error(e);
      res.status(500).json({ error: String(e?.message ?? e) });
    });

app.get('/api/state', (_req, res) => res.json(getState()));

app.post('/api/reset', (_req, res) => {
  reset();
  res.json(getState());
});

function makeEssay(e: { title?: string; student?: string; text: string }, i: number): Essay {
  return {
    id: randomUUID().slice(0, 8),
    title: e.title?.trim() || `Essay ${i + 1}`,
    student: e.student?.trim() || e.title?.trim() || `Student ${i + 1}`,
    text: e.text.trim(),
    sentences: splitSentences(e.text),
  };
}

/** Upload: rubric_1, essays_1*, learning_materials_1* */
app.post('/api/upload', (req, res) => {
  const { rubricText, essays, materials } = req.body as {
    rubricText?: string;
    essays?: { title?: string; student?: string; text: string }[];
    materials?: { name: string; text: string }[];
  };
  try {
    const rubric = rubricText ? parseRubric(rubricText) : undefined;
    const s = update((s) => {
      if (rubric) {
        s.rubric = rubric;
        // A new rubric invalidates everything derived from the old one.
        s.considerations = [];
        s.evidenceSpans = [];
        s.mapping = { status: 'idle', done: 0, total: 0 };
        s.scores = {};
        s.similarityScores = [];
      }
      if (essays?.length) {
        s.essays.push(...essays.filter((e) => e.text?.trim()).map((e, i) => makeEssay(e, s.essays.length + i)));
        if (s.considerations.length) s.mapping = { ...s.mapping, status: 'idle' };
      }
      if (materials?.length) s.materials.push(...materials.filter((m) => m.text?.trim()).map((m) => ({ id: randomUUID().slice(0, 8), name: m.name, text: m.text })));
    });
    res.json(s);
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});

app.post('/api/sample', (_req, res) => {
  const dir = path.resolve('samples');
  reset();
  const essays = fs
    .readdirSync(path.join(dir, 'essays'))
    .filter((f) => f.endsWith('.txt'))
    .sort()
    .map((f) => {
      const raw = fs.readFileSync(path.join(dir, 'essays', f), 'utf8');
      const [first, ...rest] = raw.split('\n');
      return { title: first.replace(/^#\s*/, ''), student: f.replace(/\.txt$/, '').replace(/^\d+-/, ''), text: rest.join('\n') };
    });
  const s = update((s) => {
    s.rubric = parseRubric(fs.readFileSync(path.join(dir, 'rubric.md'), 'utf8'));
    s.essays = essays.map(makeEssay);
    s.materials = [{ id: 'm1', name: 'Writing guide: argumentative essays', text: fs.readFileSync(path.join(dir, 'materials.md'), 'utf8') }];
  });
  res.json(s);
});

app.delete('/api/essays/:id', (req, res) => {
  res.json(
    update((s) => {
      s.essays = s.essays.filter((e) => e.id !== req.params.id);
      s.evidenceSpans = s.evidenceSpans.filter((e) => e.essayId !== req.params.id);
      if (s.baselineEssayId === req.params.id) {
        s.baselineEssayId = null;
        s.similarityScores = [];
      }
    }),
  );
});

/** Process 1: model_1 decompose~ then model_1 extract (runs in background; client polls /api/state). */
app.post('/api/map', (req, res) => {
  const s = getState();
  if (!s.rubric || s.essays.length === 0) return res.status(400).json({ error: 'Upload a rubric and at least one essay first.' });
  if (s.mapping.status === 'decomposing' || s.mapping.status === 'extracting') return res.json(s);
  const redecompose = Boolean(req.body?.redecompose) || s.considerations.length === 0;
  update((s) => (s.mapping = { status: redecompose ? 'decomposing' : 'extracting', done: 0, total: s.essays.length }));
  res.json(getState());
  (async () => {
    try {
      if (redecompose) {
        const considerations = await decomposeRubric(s.rubric!);
        update((s) => {
          s.considerations = considerations;
          s.evidenceSpans = [];
          s.mapping.status = 'extracting';
        });
      }
      const st = getState();
      const todo = st.essays.filter((e) => !st.evidenceSpans.some((sp) => sp.essayId === e.id) || redecompose);
      update((s) => (s.mapping = { status: 'extracting', done: s.essays.length - todo.length, total: s.essays.length }));
      await Promise.all(
        todo.map(async (essay) => {
          const spans = await extractEvidence(essay, st.considerations);
          update((s) => {
            s.evidenceSpans = s.evidenceSpans.filter((x) => x.essayId !== essay.id).concat(spans);
            s.mapping.done++;
          });
        }),
      );
      update((s) => (s.mapping.status = 'done'));
    } catch (e: any) {
      console.error(e);
      update((s) => (s.mapping = { ...s.mapping, status: 'error', error: String(e.message ?? e) }));
    }
  })();
});

/** Process 3: human select baseline → model_2 translate → tool_2 match */
app.post(
  '/api/baseline',
  wrap(async (req, res) => {
    const { essayId } = req.body as { essayId: string | null };
    if (!essayId) return res.json(update((s) => ((s.baselineEssayId = null), (s.similarityScores = []))));
    const s = getState();
    if (!s.essays.some((e) => e.id === essayId)) return res.status(404).json({ error: 'Unknown essay' });
    update((s) => (s.baselineEssayId = essayId));
    const scores = await benchmark(getState(), essayId);
    if (getState().baselineEssayId !== essayId) return res.json(getState()); // a newer baseline was chosen meanwhile
    res.json(update((s) => (s.similarityScores = scores)));
  }),
);

/** Process 4: model_1 generate~ comparison of current essay vs baseline */
app.post(
  '/api/compare',
  wrap(async (req, res) => {
    const { essayId, regenerate } = req.body as { essayId: string; regenerate?: boolean };
    const s = getState();
    const baselineId = s.baselineEssayId;
    const current = s.essays.find((e) => e.id === essayId);
    const baseline = s.essays.find((e) => e.id === baselineId);
    if (!current || !baseline) return res.status(400).json({ error: 'Need an open essay and an active baseline.' });
    if (current.id === baseline.id) return res.status(400).json({ error: 'This essay is the baseline.' });
    const cached = s.comparisons.find((c) => c.essayId === essayId && c.baselineId === baselineId);
    if (cached && !regenerate) return res.json(cached);
    const comparison = await compareEssays(current, baseline);
    update((s) => {
      s.comparisons = s.comparisons.filter((c) => !(c.essayId === essayId && c.baselineId === baselineId)).concat(comparison);
    });
    res.json(comparison);
  }),
);

/** Process 5: human evaluate → scores_1* (validated against the rubric; never model-generated) */
app.put('/api/scores', (req, res) => {
  const { essayId, criterionId, value } = req.body as { essayId: string; criterionId: string; value: number | null };
  const s = getState();
  const crit = s.rubric?.criteria.find((c) => c.id === criterionId);
  if (!crit || !s.essays.some((e) => e.id === essayId)) return res.status(400).json({ error: 'Unknown essay or criterion' });
  if (value !== null && (typeof value !== 'number' || value < 0 || value > crit.maxPoints))
    return res.status(400).json({ error: `Score must be between 0 and ${crit.maxPoints}` });
  res.json(
    update((s) => {
      s.scores[essayId] ??= {};
      if (value === null) delete s.scores[essayId][criterionId];
      else s.scores[essayId][criterionId] = value;
    }),
  );
});

/** Process 6: tool_3 match → model_1 generate~ feedback_drafts_1* */
app.post(
  '/api/feedback/drafts',
  wrap(async (req, res) => {
    const { essaySnippets, rubricSnippets, request } = req.body as {
      essaySnippets: string[];
      rubricSnippets: string[];
      request: FeedbackRequest;
    };
    if (request !== 'justification' && request !== 'improvement') return res.status(400).json({ error: 'Invalid feedback request' });
    if (!essaySnippets?.length && !rubricSnippets?.length) return res.status(400).json({ error: 'Select at least one excerpt or descriptor.' });
    const passages = await retrievePassages(essaySnippets, rubricSnippets, getState().materials);
    const drafts = await generateFeedbackDrafts(essaySnippets, rubricSnippets, request, passages);
    res.json({ passages, drafts });
  }),
);

/** Process 6: human evaluate (approval) → tool_1 execute → recorded_feedback_1 */
app.post('/api/feedback/record', (req, res) => {
  const b = req.body as {
    essayId: string;
    text: string;
    sourceDraft: string;
    request: FeedbackRequest;
    essaySnippets: string[];
    rubricSnippets: string[];
    approved: boolean;
  };
  if (!b.approved) return res.status(400).json({ error: 'Feedback must be approved by the grader before it is recorded.' });
  if (!b.text?.trim()) return res.status(400).json({ error: 'Feedback is empty.' });
  if (!getState().essays.some((e) => e.id === b.essayId)) return res.status(404).json({ error: 'Unknown essay' });
  res.json(
    update((s) =>
      s.recordedFeedback.push({
        id: randomUUID().slice(0, 8),
        essayId: b.essayId,
        request: b.request,
        text: b.text.trim(),
        sourceDraft: b.sourceDraft,
        aiSimilarity: editSimilarity(b.sourceDraft, b.text),
        essaySnippets: b.essaySnippets ?? [],
        rubricSnippets: b.rubricSnippets ?? [],
        createdAt: new Date().toISOString(),
      }),
    ),
  );
});

app.delete('/api/feedback/:id', (req, res) => {
  res.json(update((s) => (s.recordedFeedback = s.recordedFeedback.filter((f) => f.id !== req.params.id))));
});

if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.resolve('dist')));
  app.get('*', (_req, res) => res.sendFile(path.resolve('dist/index.html')));
}

const PORT = Number(process.env.PORT || 3001);
app.listen(PORT, () => console.log(`System X API on http://localhost:${PORT}`));
