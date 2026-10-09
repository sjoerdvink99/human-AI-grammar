// Application state and the orchestration of all six processes. One in-memory session.
import { makeRng } from './rng.mjs';
import { builtinDatasets, datasetFromCsv, datasetSummary } from './datasets.mjs';
import { defaultTemplate, validateTemplate, initSupernet, trainSupernet, accuracy, paramCount } from './supernet.mjs';
import { generateMasks, masksToArchs, evaluatePopulation, pathFitness, nextGeneration, opsToMask, complexity } from './search.mjs';
import { sampleArchitectures, distanceMatrix, classicalMDS, pointsInRegion, generateFromRegion, pathFrequency, pruneTemplate } from './space.mjs';

export function createApp({ generationDelay = 250, maxGenerations = 200 } = {}) {
  const s = {
    datasets: builtinDatasets(),          // datasets_1*
    dataset: null,                        // dataset_1
    templates: [],                        // template_1, template_2, template_3, … (all versions kept)
    weights: null,                        // weights_1 (supernet)
    weightsTemplateVersion: null,
    training: { status: 'idle', epoch: 0, epochs: 0, loss: [] }, // training_loss_1
    search: null,
    candidateMasks2: null,                // candidate_masks_2* (process 4), seeds the next search start
    space: null,                          // processes 3/4
    final: null,                          // final_architecture_1 + final_accuracy_1
    error: null,
  };
  const rng = makeRng(2024);
  const template = () => s.templates[s.templates.length - 1];
  const pushTemplate = (t, source) => s.templates.push({ ...t, version: s.templates.length + 1, source });

  // ---------------- Process 1 ----------------
  function uploadDataset(name, csv) {
    const ds = datasetFromCsv(name || 'upload', csv);
    s.datasets.push(ds);
    return datasetSummary(ds);
  }
  // [human select] datasets_1* -> dataset_1, then [tool select] -> template_1
  function selectDataset(id) {
    const ds = s.datasets.find((d) => d.id === id);
    if (!ds) throw new Error('unknown dataset ' + id);
    stopSearchLoop();
    Object.assign(s, { dataset: ds, templates: [], weights: null, weightsTemplateVersion: null, search: null, space: null, final: null, candidateMasks2: null });
    s.training = { status: 'idle', epoch: 0, epochs: 0, loss: [] };
    pushTemplate(defaultTemplate(ds), 'tool select (default for dataset)');
  }
  // [human modify] template_1 -> template_2
  function modifyTemplate(t) {
    if (!s.dataset) throw new Error('select a dataset first');
    if (s.training.status === 'running') throw new Error('wait for training to finish');
    const v = validateTemplate(t);
    pushTemplate(v, 'human modify (template editor)');
    // An edited template must be (re)trained: shapes or the set of trainable ops may have changed.
    stopSearchLoop();
    Object.assign(s, { weights: null, weightsTemplateVersion: null, search: null, space: null, final: null, candidateMasks2: null });
    s.training = { status: 'idle', epoch: 0, epochs: 0, loss: [] };
  }
  // [tool train] dataset_1 + template_2 -> weights_1 + training_loss_1
  function train() {
    if (!s.dataset) throw new Error('select a dataset first');
    if (s.training.status === 'running') throw new Error('already training');
    if (s.search?.status === 'running') throw new Error('pause the search before retraining');
    const t = template(), ds = s.dataset;
    const net = initSupernet(t, ds.features.length, ds.classes.length, 11);
    s.training = { status: 'running', epoch: 0, epochs: t.epochs, loss: [], templateVersion: t.version };
    trainSupernet(net, t, ds.split.train, {
      onEpoch: (e, losses) => { s.training.epoch = e; s.training.loss = [...losses]; },
    }).then(() => {
      s.weights = net;
      s.weightsTemplateVersion = t.version;
      s.training.status = 'done';
    }).catch((e) => { s.training.status = 'error'; s.error = e.message; });
  }

  // ---------------- Process 2 ----------------
  let timer = null;
  function stopSearchLoop() { if (timer) clearTimeout(timer); timer = null; }

  function evaluateInto(search) {
    search.validationScores = evaluatePopulation(s.weights, search.population, s.dataset.split.val); // validation_scores_1*
    search.pathFitness = pathFitness(search.population, search.validationScores, search.config.lambda); // path_fitness_1*
    const f = search.pathFitness, v = search.validationScores;
    const bi = f.indexOf(Math.max(...f));
    search.history.push({
      generation: search.generation,
      bestFitness: f[bi], meanFitness: f.reduce((a, b) => a + b, 0) / f.length,
      bestScore: Math.max(...v), meanScore: v.reduce((a, b) => a + b, 0) / v.length,
      best: search.population[bi].key,
    });
    for (const [i, a] of search.population.entries()) {
      const prev = search.archive.get(a.key);
      if (!prev || prev.generation < search.generation) search.archive.set(a.key, { score: v[i], fitness: f[i], generation: search.generation });
    }
  }

  function startSearch(config = {}) {
    if (!s.weights) throw new Error('train the supernet first');
    if (s.training.status === 'running') throw new Error('training in progress');
    stopSearchLoop();
    const c = {
      populationSize: clampInt(config.populationSize ?? 20, 4, 100),
      elite: clampInt(config.elite ?? 5, 1, 50),
      mutationRate: clampNum(config.mutationRate ?? 0.15, 0, 1),
      lambda: clampNum(config.lambda ?? 0.02, 0, 1),
    };
    if (c.elite >= c.populationSize) c.elite = Math.max(1, Math.floor(c.populationSize / 4));
    const t = template();
    const seeds = s.candidateMasks2 || [];
    const candidateMasks1 = generateMasks(t, c.populationSize, rng, seeds);        // [tool generate]
    const population = masksToArchs(candidateMasks1, t, rng);                         // [tool translate]
    s.search = { status: 'running', stop: 'running', config: c, generation: 0, population, history: [], archive: new Map(), seeded: seeds.length, templateVersion: t.version };
    s.final = null;
    evaluateInto(s.search);                                                           // [tool evaluate] ×2
    scheduleGeneration();
  }

  function scheduleGeneration() {
    stopSearchLoop();
    timer = setTimeout(() => { timer = null; runGeneration(); }, generationDelay);
  }

  // One loop round: select -> compose -> modify -> translate -> compose -> evaluate.
  function runGeneration() {
    const sr = s.search;
    if (!sr || sr.status !== 'running') return;
    const t = template();
    const g = nextGeneration({ population: sr.population, fitness: sr.pathFitness, template: t, config: sr.config, rng });
    sr.lastStep = { elites: g.elites.length, parents: g.parents.length, offspring: g.offspring.length };
    // re-translate so members carried over from before a pruning respect the current template
    sr.population = masksToArchs(g.population.map((a) => opsToMask(a.ops)), t, rng);
    sr.templateVersion = t.version;
    sr.generation += 1;
    evaluateInto(sr);
    if (sr.generation >= maxGenerations) { sr.status = 'paused'; sr.stop = 'paused'; sr.note = `paused at the ${maxGenerations}-generation cap`; return; }
    scheduleGeneration();
  }
  function stepSearch() { // single generation while paused
    if (!s.search || s.search.status !== 'paused') throw new Error('pause the search to step');
    s.search.status = 'running'; runGeneration(); stopSearchLoop();
    if (s.search.status === 'running') { s.search.status = 'paused'; }
  }
  function pauseSearch() { if (s.search?.status === 'running') { stopSearchLoop(); s.search.status = 'paused'; s.search.stop = 'paused'; } }
  function resumeSearch() { if (s.search?.status === 'paused') { s.search.status = 'running'; s.search.stop = 'running'; s.search.note = null; scheduleGeneration(); } }

  // ---------------- Process 3 ----------------
  function computeSpace(n = 300) {
    const t = template();
    if (!t) throw new Error('select a dataset first');
    const include = s.search?.population ?? [];
    const sampled = sampleArchitectures(t, clampInt(n, 20, 800), rng, include);    // [tool generate]
    const D = distanceMatrix(sampled);                                               // [tool match]
    const positions = classicalMDS(D, rng);                                          // [tool translate]
    s.space = { templateVersion: t.version, sampled, positions, generation: s.search?.generation ?? null, region: null, regionCandidates: [], focusedCandidates: [] };
  }

  // ---------------- Process 4 ----------------
  function selectRegion(region, n = 8) {
    if (!s.space) throw new Error('compute the search view first');
    for (const k of ['x0', 'x1', 'y0', 'y1']) if (!Number.isFinite(+region?.[k])) throw new Error('region needs x0,x1,y0,y1');
    const idx = pointsInRegion(s.space.positions, region);                          // [tool select]
    s.space.region = region;
    s.space.regionCandidates = idx;
    if (!idx.length) { s.space.focusedCandidates = []; s.candidateMasks2 = null; return; }
    const masks = generateFromRegion(idx.map((i) => s.space.sampled[i]), template(), clampInt(n, 1, 50), rng); // [tool generate]
    s.candidateMasks2 = masks;
    s.space.focusedCandidates = masksToArchs(masks, template(), rng);              // [tool translate]
  }
  function clearRegion() { if (s.space) { s.space.region = null; s.space.regionCandidates = []; s.space.focusedCandidates = []; } s.candidateMasks2 = null; }

  // ---------------- Process 5 ----------------
  function prune(selectedPaths, mode) {
    if (!Array.isArray(selectedPaths) || !selectedPaths.length) throw new Error('select at least one op on the template');
    const next = pruneTemplate(template(), selectedPaths, mode === 'keep' ? 'keep' : 'prune');
    pushTemplate(next, `human modify (${mode === 'keep' ? 'keep only' : 'prune'} ${selectedPaths.length} selected path(s))`);
    // shapes unchanged, so the trained shared weights stay valid for the new template version
    if (s.weights) s.weightsTemplateVersion = template().version;
  }

  // ---------------- Process 6 ----------------
  // [human specify] search_stop_1 = stop -> [tool select] best -> [tool evaluate] final accuracy
  function stopAndFinalize() {
    const sr = s.search;
    if (!sr) throw new Error('no search to stop');
    stopSearchLoop();
    sr.status = 'stopped'; sr.stop = 'stopped';
    const v = sr.validationScores;
    const bi = v.indexOf(Math.max(...v));
    const arch = sr.population[bi];
    const ds = s.dataset, t = template();
    s.final = { status: 'running', arch, validationScore: v[bi], generation: sr.generation, epoch: 0, epochs: t.epochs, loss: [] };
    const net = initSupernet({ ...t, layers: t.layers }, ds.features.length, ds.classes.length, 99);
    const final = s.final;
    trainSupernet(net, t, ds.split.train, {
      seed: 5, opsFor: () => arch.ops,
      onEpoch: (e, losses) => { final.epoch = e; final.loss = [...losses]; },
    }).then(() => {
      final.supernetTestAccuracy = accuracy(s.weights, arch.ops, ds.split.test);
      final.testAccuracy = accuracy(net, arch.ops, ds.split.test);    // final_accuracy_1
      final.params = paramCount(arch.ops, t.hidden, ds.features.length, ds.classes.length);
      final.status = 'done';
    }).catch((e) => { final.status = 'error'; s.error = e.message; });
  }

  // ---------------- snapshot for the client ----------------
  function snapshot() {
    const sr = s.search, t = template();
    const archive = sr ? Object.fromEntries(sr.archive) : {};
    return {
      datasets: s.datasets.map(datasetSummary),
      dataset: s.dataset ? s.dataset.id : null,
      templates: s.templates,
      template: t ?? null,
      weightsReady: !!s.weights,
      weightsTemplateVersion: s.weightsTemplateVersion,
      training: s.training,
      search: sr && {
        status: sr.status, stop: sr.stop, note: sr.note ?? null, config: sr.config, generation: sr.generation, seeded: sr.seeded,
        population: sr.population.map((a, i) => ({ ...a, score: sr.validationScores[i], fitness: sr.pathFitness[i], complexity: complexity(a) })),
        history: sr.history, lastStep: sr.lastStep ?? null,
        pathFrequency: t ? pathFrequency(t, sr.population, sr.pathFitness) : null,
      },
      space: s.space && { ...s.space, scores: s.space.sampled.map((a) => archive[a.key]?.score ?? null), inPopulation: s.space.sampled.map((a) => !!sr?.population.some((p) => p.key === a.key)) },
      candidateMasks2: s.candidateMasks2,
      final: s.final,
      error: s.error,
    };
  }

  return { s, uploadDataset, selectDataset, modifyTemplate, train, startSearch, pauseSearch, resumeSearch, stepSearch, computeSpace, selectRegion, clearRegion, prune, stopAndFinalize, snapshot, stopSearchLoop };
}

function clampInt(v, lo, hi) { v = Math.round(+v); if (!Number.isFinite(v)) throw new Error('expected a number'); return Math.min(hi, Math.max(lo, v)); }
function clampNum(v, lo, hi) { v = +v; if (!Number.isFinite(v)) throw new Error('expected a number'); return Math.min(hi, Math.max(lo, v)); }
