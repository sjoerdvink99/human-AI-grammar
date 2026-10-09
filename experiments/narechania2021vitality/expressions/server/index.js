import express from 'express';
import { readFileSync, existsSync } from 'node:fs';
import { matchByVectors, centroid } from './match.js';
import { specterEmbed } from './embeddings.js';

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(express.static('public'));

let corpus = null;
function loadCorpus() {
  if (!corpus && existsSync('data/corpus.json')) corpus = JSON.parse(readFileSync('data/corpus.json', 'utf8'));
  return corpus;
}
const lite = p => ({ id: p.id, title: p.title, authors: p.authors, year: p.year, venue: p.venue, doi: p.doi, abstract: p.abstract, keywords: p.keywords });

// paper_corpus + specter_projection* + glove_projection* (input of process 2)
app.get('/api/corpus', (req, res) => {
  const c = loadCorpus();
  if (!c) return res.status(503).json({ error: 'data/corpus.json not built yet - run `npm run pipeline`.' });
  res.json({ built: c.built, papers: c.papers.map(p => ({ ...lite(p), specterXY: p.specterXY, gloveXY: p.gloveXY })) });
});

// Process 3, [tool_6 match]: seed_papers + similarity_settings -> similar_papers + similarity_scores
app.post('/api/similar', (req, res) => {
  const c = loadCorpus();
  const { seedIds = [], settings = {} } = req.body || {};
  const embedding = settings.embedding === 'glove' ? 'glove' : 'specter';
  const k = Math.max(1, Math.min(100, Number(settings.k) || 20));
  const seeds = c.papers.filter(p => seedIds.includes(p.id));
  if (!seeds.length) return res.status(400).json({ error: 'select at least one seed paper' });
  const query = centroid(seeds.map(p => p[embedding]));
  const results = matchByVectors(c.papers, p => p[embedding], query, { k, exclude: new Set(seedIds) });
  res.json({ embedding, results: results.map(r => ({ paper: lite(r.paper), score: r.score })) });
});

// Process 4: working_abstract -> [model_1 translate] -> query_embedding -> [tool_6 match]
app.post('/api/abstract', async (req, res) => {
  const c = loadCorpus();
  const title = String(req.body?.title || '').trim();
  const abstract = String(req.body?.abstract || '').trim();
  const k = Math.max(1, Math.min(100, Number(req.body?.k) || 20));
  if (abstract.length < 30) return res.status(400).json({ error: 'abstract must be at least 30 characters' });
  try {
    const [query_embedding] = await specterEmbed([{ id: 'query', title: title || '(untitled)', abstract }]);
    const results = matchByVectors(c.papers, p => p.specter, query_embedding, { k });
    res.json({ query_embedding, axes: c.axes.specter, results: results.map(r => ({ paper: lite(r.paper), score: r.score })) });
  } catch (e) {
    res.status(502).json({ error: `model step failed: ${e.message}` });
  }
});

const port = Number(process.env.PORT || 3000);
app.listen(port, () => console.log(`System X on http://localhost:${port}`));
