import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { refineComparisons, refineDocumentation } from './operations';

const app = express();
app.use(express.json({ limit: '1mb' }));

function isStringArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((s) => typeof s === 'string');
}

// Process 1 — [model modify]~ : draft_texts_1 → documentation_1
app.post('/api/documentation', async (req, res) => {
  const { chartTitle, sketchType, subject, draftTexts } = req.body ?? {};
  if (!isStringArray(draftTexts) || draftTexts.length === 0) {
    return res.status(400).json({ error: 'draftTexts must be a non-empty string array' });
  }
  res.json(
    await refineDocumentation({
      chartTitle: String(chartTitle ?? ''),
      sketchType: String(sketchType ?? ''),
      subject: String(subject ?? ''),
      draftTexts,
    }),
  );
});

// Process 2 — [model modify]~ : comparison_drafts_1* → comparison_texts_1*
app.post('/api/comparisons', async (req, res) => {
  const { chartTitle, comparisonDrafts } = req.body ?? {};
  if (!isStringArray(comparisonDrafts)) {
    return res.status(400).json({ error: 'comparisonDrafts must be a string array' });
  }
  res.json(await refineComparisons({ chartTitle: String(chartTitle ?? ''), comparisonDrafts }));
});

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
  app.use(express.static(dist));
  app.use((_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`API listening on http://localhost:${port}`));
