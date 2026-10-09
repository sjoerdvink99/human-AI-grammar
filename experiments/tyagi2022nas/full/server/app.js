// Application state and the actions behind every process of the design.
import { makeRng } from './rng.js';
import { listDatasets, loadDataset } from './datasets.js';
import { defaultTemplateFor, applyEdit, cloneTemplate } from './template.js';
import { createWeights, syncWeights, trainSteps, evaluateArch } from './supernet.js';
import { createSearch, runGeneration, repairPopulation, pathFrequency } from './evolution.js';
import { computeOverview, steerToRegion } from './overview.js';

export function createApp({ seed = 42 } = {}) {
  const rng = makeRng(seed);
  let overviewCounter = 0;
  const s = {
    dataset: null,          // dataset_1
    template: null,         // template_n (latest)
    templateHistory: [],    // earlier template versions (template_1, template_2, ...)
    weights: null,          // weights_1
    trainingLoss: [],       // training_loss_1: {step, loss, templateVersion}
    mode: 'idle',           // idle | training | searching | stopped
    search: createSearch(),
    overview: null,         // search_view_1 data
    region: null,           // search_region_1
    regionInfo: null,
    final: null,            // final_architecture_1 + final_accuracy_1
    error: null,
  };

  // ---- Process 1 ----
  function selectDataset(id) {
    // [human select] dataset_1, then [tool select] the corresponding template_1
    s.dataset = loadDataset(id);
    s.template = defaultTemplateFor(s.dataset);
    s.templateHistory = [];
    s.weights = createWeights();
    syncWeights(s.weights, s.template, rng);
    s.trainingLoss = [];
    s.mode = 'idle';
    s.search = createSearch();
    s.overview = null; s.region = null; s.regionInfo = null; s.final = null;
  }

  // [human modify] template_1 -> template_2 (process 1) and template_2 -> template_3 (process 5)
  function editTemplate(edit) {
    if (!s.template) throw new Error('Choose a dataset first');
    const next = applyEdit(s.template, edit);
    s.templateHistory.push(cloneTemplate(s.template));
    s.template = next;
    syncWeights(s.weights, s.template, rng);
    if (s.search.population.length) {
      repairPopulation(s.search, s.template, rng);
      s.search.restrict = null; s.region = null; s.regionInfo = null; s.search.injected = [];
      s.search.pathFrequency = pathFrequency(s.search.population);
    }
    return s.template;
  }

  // [tool train] runs while mode === 'training'; the user decides when to stop.
  function setTraining(on) {
    if (!s.template) throw new Error('Choose a dataset first');
    if (on) {
      s.mode = 'training';
      // Weights will change, so cached validation scores of the population are stale.
      for (const a of s.search.population) a.acc = undefined;
    } else if (s.mode === 'training') s.mode = 'idle';
  }

  // ---- Process 2 ----
  function setSearch(action) {
    if (!s.template) throw new Error('Choose a dataset first');
    if (action === 'start') {
      if (s.weights.step === 0) throw new Error('Train the template before searching');
      s.final = null;
      s.mode = 'searching';
    } else if (action === 'pause') {
      if (s.mode === 'searching') s.mode = 'idle';
      refreshOverview();
    } else if (action === 'step') {
      if (s.weights.step === 0) throw new Error('Train the template before searching');
      runGeneration(s.search, s.weights, s.template, s.dataset, rng);
    }
  }

  // ---- Process 3 ----
  function refreshOverview() {
    if (!s.template) throw new Error('Choose a dataset first');
    s.overview = computeOverview(s.template, s.search, rng);
    s.overview.computedAt = ++overviewCounter;
    return s.overview;
  }

  // ---- Process 4 ----
  function selectRegion(region) {
    if (!region) {
      s.region = null; s.regionInfo = null; s.search.restrict = null; s.search.injected = [];
      return null;
    }
    if (!s.overview) throw new Error('Compute the search-space view first');
    const r = steerToRegion(s.overview, region, s.template, s.search, rng);
    s.region = region;
    s.regionInfo = {
      regionCandidates: r.regionCandidates,
      restrict: r.restrict,
      focused: r.focused.map((a) => ({ id: a.id, sig: a.sig, cells: a.cells })),
    };
    return s.regionInfo;
  }

  // ---- Process 6 ----
  function stopAndSelect() {
    // [human specify] search_stop_1 = 'stop'; [tool select] best of the evaluated population;
    // [tool evaluate] its accuracy on the held-out test split with the shared weights.
    if (!s.search.population.length) throw new Error('Run the search first');
    s.mode = 'stopped';
    for (const a of s.search.population) if (a.acc === undefined) a.acc = evaluateArch(s.weights, s.template, a, s.dataset.val);
    const best = [...s.search.population].sort((a, b) => b.acc - a.acc)[0];
    s.final = {
      architecture: { id: best.id, sig: best.sig, cells: best.cells },
      validationAccuracy: best.acc,
      testAccuracy: evaluateArch(s.weights, s.template, best, s.dataset.test),
      generation: s.search.generation,
      templateVersion: s.template.version,
    };
    return s.final;
  }

  // Background loop: one slice of work per tick.
  function tick() {
    try {
      if (s.mode === 'training') {
        const losses = trainSteps(s.weights, s.template, s.dataset, rng, 15);
        for (const l of losses) s.trainingLoss.push({ step: s.trainingLoss.length, loss: l, templateVersion: s.template.version });
      } else if (s.mode === 'searching') {
        runGeneration(s.search, s.weights, s.template, s.dataset, rng);
      }
      s.error = null;
    } catch (e) {
      s.error = e.message;
      s.mode = 'idle';
    }
  }

  function snapshot() {
    const loss = s.trainingLoss;
    const every = Math.max(1, Math.ceil(loss.length / 600));
    const lossOut = [];
    for (let i = 0; i < loss.length; i += every) {
      const chunk = loss.slice(i, i + every);
      lossOut.push({ step: i, loss: chunk.reduce((a, b) => a + b.loss, 0) / chunk.length, templateVersion: chunk[0].templateVersion });
    }
    const sr = s.search;
    return {
      mode: s.mode,
      error: s.error,
      dataset: s.dataset && { id: s.dataset.id, name: s.dataset.name, features: s.dataset.features, classes: s.dataset.classes, train: s.dataset.train.length, val: s.dataset.val.length, test: s.dataset.test.length },
      template: s.template,
      templateVersions: s.templateHistory.map((t) => t.version),
      trainingSteps: s.weights?.step ?? 0,
      trainingLoss: lossOut,
      search: {
        generation: sr.generation,
        history: sr.history,
        population: sr.population.map((a) => ({ id: a.id, sig: a.sig, cells: a.cells, acc: a.acc ?? null, origin: a.origin })),
        evaluatedCount: sr.archive.size,
        pathFitness: sr.pathFitness,
        pathFrequency: sr.pathFrequency,
        elites: sr.lastElites,
        parents: sr.lastParents,
        restricted: !!sr.restrict,
        injectedPending: sr.injected.length,
      },
      overviewStamp: s.overview ? s.overview.computedAt : null,
      region: s.region,
      regionInfo: s.regionInfo,
      final: s.final,
    };
  }

  return {
    state: s, listDatasets, selectDataset, editTemplate, setTraining, setSearch,
    refreshOverview, selectRegion, stopAndSelect, tick, snapshot,
  };
}
