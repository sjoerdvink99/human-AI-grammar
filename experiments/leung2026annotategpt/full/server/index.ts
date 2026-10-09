import express from 'express';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { addHistory, loadHistory, matchHistory } from './annotationHistory.ts';
import { inferPurpose } from './model1InferPurpose.ts';
import { generateFeedback } from './model2GenerateFeedback.ts';
import { STROKE_TYPES, type StrokeType } from '../src/types.ts';

const app = express();
app.use(express.json({ limit: '25mb' }));

const asStrokeTypes = (x: unknown): StrokeType[] =>
  Array.isArray(x) ? x.filter((s): s is StrokeType => (STROKE_TYPES as readonly string[]).includes(s)) : [];

// Process 2 [tool match]
app.post('/api/history/match', async (req, res) => {
  const history = await loadHistory();
  res.json({ matches: matchHistory(history, asStrokeTypes(req.body.strokeTypes), String(req.body.annotatedText ?? '')) });
});

// Process 2 [tool modify]
app.post('/api/history', async (req, res) => {
  const purpose = String(req.body.purpose ?? '').trim();
  if (!purpose) return res.status(400).json({ error: 'purpose required' });
  const entry = await addHistory({
    purpose,
    strokeTypes: asStrokeTypes(req.body.strokeTypes),
    annotatedText: String(req.body.annotatedText ?? ''),
  });
  res.json({ entry });
});

app.get('/api/history', async (_req, res) => res.json({ history: await loadHistory() }));

// Process 2 [model_1 generate]~
app.post('/api/purpose', async (req, res) => {
  try {
    const { annotationImages, annotatedText, strokeTypes, historyMatches, avoid } = req.body;
    if (!annotationImages?.closeUp || !annotationImages?.context) throw new Error('annotation images missing');
    const options = await inferPurpose({
      annotationImages,
      annotatedText,
      strokeTypes: asStrokeTypes(strokeTypes),
      historyMatches: Array.isArray(historyMatches) ? historyMatches : [],
      avoid: Array.isArray(avoid) ? avoid.map(String) : [],
    });
    res.json({ options });
  } catch (e) {
    console.error(e);
    res.status(502).json({ error: (e as Error).message });
  }
});

// Process 3 [model_2 generate]~
app.post('/api/feedback', async (req, res) => {
  try {
    const documentText = String(req.body.documentText ?? '');
    const confirmedPurpose = String(req.body.confirmedPurpose ?? '').trim();
    if (!documentText || !confirmedPurpose) throw new Error('documentText and confirmedPurpose required');
    const suggestions = await generateFeedback({
      documentText,
      confirmedPurpose,
      sourceText: req.body.sourceText ? String(req.body.sourceText) : undefined,
    });
    res.json({ suggestions });
  } catch (e) {
    console.error(e);
    res.status(502).json({ error: (e as Error).message });
  }
});

if (process.env.NODE_ENV === 'production' && existsSync('dist')) {
  app.use(express.static('dist'));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.resolve('dist/index.html')));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`API on http://localhost:${port}`));
