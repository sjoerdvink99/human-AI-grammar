import { describe, expect, it } from 'vitest';
import { builtinDatasets, parseCsv } from './datasets';
import { edgeCount, isAcyclic, shd, toggleEdge } from './graph';
import { makeRng } from './random';
import { Scorer } from './scoring';
import { selectInitialGraph, trainModel } from './process1';
import { defaultConfig, decodeGenome, evaluatePopulation, initialPopulation, nextGeneration } from './process2';
import { generateLandscapeGraphs, matchGraphs, projectMDS } from './process3';
import { breedFromGraphs, decodeAll, graphsInRegion } from './process4';
import { applyConsensus, edgeFrequency } from './process5';
import { evaluateGraph, pickGraph } from './process6';

const data = builtinDatasets[0]; // Temperature, IceCream, Swimmers, Sunburn, Drownings

describe('process 1', () => {
  it('selects an acyclic initial graph containing the strong true edges', () => {
    const g = selectInitialGraph(data);
    expect(isAcyclic(g)).toBe(true);
    expect(g.adj[0][1]).toBe(1); // Temperature → IceCream
    expect(g.adj[2][4]).toBe(1); // Swimmers → Drownings
  });
  it('trains coefficients and scores', () => {
    const g = selectInitialGraph(data);
    const { model, evaluation } = trainModel(data, g);
    expect(model.weights[0][1]).toBeGreaterThan(0.4);
    expect(evaluation.r2[1]).toBeGreaterThan(0.3);
    expect(Number.isFinite(evaluation.score)).toBe(true);
  });
  it('rejects edits that create cycles', () => {
    const g = selectInitialGraph(data);
    expect(toggleEdge(g, 4, 0)).toBeNull(); // Drownings → Temperature closes a cycle
  });
  it('parses CSV keeping numeric columns', () => {
    const d = parseCsv('x', 'a,b,name\n1,2,foo\n3,4,bar\n5,7,baz');
    expect(d.columns).toEqual(['a', 'b']);
    expect(d.rows).toHaveLength(3);
  });
});

describe('process 2', () => {
  it('evolves a population of DAGs without losing fitness of the best', () => {
    const user = selectInitialGraph(data);
    const { model } = trainModel(data, user);
    const rng = makeRng(1);
    const cfg = { ...defaultConfig, populationSize: 30, generations: 5 };
    const scorer = new Scorer(data.rows);
    let pop = evaluatePopulation(initialPopulation(model, data.columns, cfg, rng), scorer, user);
    expect(shd(pop[0].graph, user)).toBe(0); // first genome reproduces the trained graph
    const best0 = Math.max(...pop.map((p) => p.fit));
    for (let k = 0; k < cfg.generations; k++) pop = evaluatePopulation(nextGeneration(pop, data.columns, cfg, rng), scorer, user);
    expect(pop).toHaveLength(cfg.populationSize);
    pop.forEach((p) => expect(isAcyclic(p.graph)).toBe(true));
    expect(Math.max(...pop.map((p) => p.fit))).toBeGreaterThanOrEqual(best0 - 1e-9);
  });
  it('decodes cyclic genomes into DAGs', () => {
    const g = decodeGenome([0, 1, 0, 0, 0, 1, 0.9, 0, 0], ['a', 'b', 'c']);
    expect(isAcyclic(g)).toBe(true);
    expect(edgeCount(g)).toBe(2);
  });
});

describe('processes 3–6', () => {
  const user = selectInitialGraph(data);
  const rng = makeRng(3);
  const graphs = generateLandscapeGraphs(user, 60, rng);
  const table = matchGraphs(graphs, user);
  const pos = projectMDS(table);
  it('builds a landscape with positions', () => {
    expect(graphs.length).toBeGreaterThan(30);
    expect(table.shd[0]).toBe(0);
    expect(pos).toHaveLength(graphs.length);
    pos.forEach(([x, y]) => expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true));
  });
  it('brushes and breeds', () => {
    const inside = graphsInRegion(pos, { x0: -100, y0: -100, x1: 100, y1: 100 });
    expect(inside).toHaveLength(graphs.length);
    const bred = decodeAll(breedFromGraphs(inside.map((i) => graphs[i]), 5, defaultConfig, rng), user.nodes, defaultConfig.threshold);
    expect(bred).toHaveLength(5);
    bred.forEach((g) => expect(isAcyclic(g)).toBe(true));
  });
  it('extracts consensus and applies it', () => {
    const f = edgeFrequency(graphs);
    expect(f[0][1]).toBeGreaterThan(0.5);
    const empty = { ...user, adj: user.adj.map((r) => r.map(() => 0)) };
    const { graph } = applyConsensus(empty, f, [[0, 1]]);
    expect(graph.adj[0][1]).toBe(1);
  });
  it('picks and evaluates', () => {
    const scorer = new Scorer(data.rows);
    const fit = graphs.map((g) => scorer.score(g));
    const best = pickGraph(graphs, fit, 'best_fit');
    expect(fit[best]).toBe(Math.max(...fit));
    const simple = pickGraph(graphs, fit, 'simplest_good');
    expect(edgeCount(graphs[simple])).toBeLessThanOrEqual(edgeCount(graphs[best]));
    expect(evaluateGraph(graphs[best]).edges).toBe(edgeCount(graphs[best]));
  });
});
