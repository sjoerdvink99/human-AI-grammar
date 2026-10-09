const express = require('express');
const path = require('path');
const fs = require('fs');
const store = require('./store');
const pipe = require('./pipeline');
const { SEMANTIC_MODES, PREDICTION_MODES } = require('./model');
const { RANKING_STRATEGIES } = require('./cluster');

const app = express();
app.use(express.json({ limit: '20mb' }));
app.use(express.static(path.join(__dirname, '..', 'public')));

// Processes that write state run one at a time.
let queue = Promise.resolve();
const serial = (fn) => { const p = queue.then(fn, fn); queue = p.catch(() => {}); return p; };

const h = (fn, { exclusive = false } = {}) => async (req, res) => {
  try {
    const out = await (exclusive ? serial(() => fn(req)) : fn(req));
    res.json(out === undefined ? { ok: true } : out);
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: String(e.message || e) });
  }
};

function publicState() {
  const s = store.get();
  return {
    reviews: s.reviews, codebook: s.codebook, annotations: s.annotations, candidatePatterns: s.candidatePatterns,
    predictionPatterns: s.predictionPatterns, linearWeights: s.linearWeights, codePredictions: s.codePredictions,
    matchedSpans: s.matchedSpans, curated: s.curated, lastRun: s.lastRun,
    modes: { semantic: Object.keys(SEMANTIC_MODES), prediction: Object.keys(PREDICTION_MODES), pattern: ['by_pattern', 'by_code', 'by_match_count'], ranking: RANKING_STRATEGIES },
  };
}

app.get('/api/state', h(() => publicState()));

// reviews_1 (process 1 starts from it)
app.post('/api/reviews', h((req) => { store.reset({ reviews: store.reviewsFromCsv(String(req.body.csv || '')) }); return publicState(); }, { exclusive: true }));
app.post('/api/reviews/sample', h(() => {
  const csv = fs.readFileSync(path.join(__dirname, '..', 'data', 'sample_reviews.csv'), 'utf8');
  store.reset({ reviews: store.reviewsFromCsv(csv) });
  return publicState();
}, { exclusive: true }));

// Process 1
app.post('/api/codebook/codes', h((req) => pipe.addCode(req.body), { exclusive: true }));
app.post('/api/annotations', h((req) => pipe.assignAnnotation(req.body), { exclusive: true }));
app.delete('/api/annotations/:id', h((req) => pipe.removeAnnotation(req.params.id), { exclusive: true }));
// Process 2
app.post('/api/run', h(() => pipe.runPatternModel(), { exclusive: true }));
app.post('/api/predictions/decide', h((req) => pipe.decidePrediction(req.body), { exclusive: true }));
// Process 3
app.post('/api/curated', h((req) => pipe.runCurated(req.body), { exclusive: true }));
// Process 4
app.post('/api/patterns/from-span', h((req) => pipe.patternsFromSpan(req.body), { exclusive: true }));
// Process 5
app.post('/api/patterns/preview', h((req) => pipe.previewPattern(req.body)));
app.put('/api/patterns/prediction/:id', h((req) => pipe.modifyPredictionPattern({ id: req.params.id, pattern: req.body.pattern }), { exclusive: true }));
// Process 6
app.post('/api/patterns/explore', h((req) => pipe.exploreCandidate(req.body)));
// Process 7
app.post('/api/codebook/revise', h((req) => pipe.reviseCodebook(req.body), { exclusive: true }));
// Processes 8-11
app.post('/api/group/semantic', h((req) => pipe.semanticGrouping(req.body)));
app.post('/api/group/prediction', h((req) => pipe.predictionGrouping(req.body)));
app.post('/api/group/pattern', h((req) => pipe.patternGrouping(req.body)));
app.post('/api/rank', h((req) => pipe.rank(req.body)));

const PORT = Number(process.env.PORT || 3000);
if (require.main === module) {
  if (!store.get().reviews.rows.length) {
    const csv = fs.readFileSync(path.join(__dirname, '..', 'data', 'sample_reviews.csv'), 'utf8');
    store.reset({ reviews: store.reviewsFromCsv(csv) });
  }
  app.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
}
module.exports = app;
