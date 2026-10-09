import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { DEFAULT_SETTINGS, type GenerationSettings, type PipelineEvent } from '../shared/types.js';
import { explorations, runExploration } from './pipeline.js';
import { evaluateImages } from './evaluate.js';
import { loadDb } from './db.js';

const app = express();
app.use(express.json({ limit: '2mb' }));

function validateSettings(s: Partial<GenerationSettings> | undefined): GenerationSettings {
  const m = { ...DEFAULT_SETTINGS, ...(s ?? {}) };
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Number(v) || lo));
  const cfgMin = clamp(m.cfgMin, 1, 30);
  return {
    numImages: Math.round(clamp(m.numImages, 1, 16)),
    cfgMin,
    cfgMax: clamp(m.cfgMax, cfgMin, 30),
    steps: Math.round(clamp(m.steps, 5, 150)),
    sampler: String(m.sampler || 'auto'),
    numRetrieved: Math.round(clamp(m.numRetrieved, 5, 200)),
    numClusters: Math.round(clamp(m.numClusters, 1, 12)),
  };
}

app.get('/api/db', (_req, res) => {
  try {
    const { rows } = loadDb();
    res.json({ rows: rows.length });
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

// Process 1: streams PipelineEvents as newline-delimited "data:" lines (SSE format over POST).
app.post('/api/explore', async (req, res) => {
  const prompt = String(req.body?.prompt ?? '').trim();
  if (!prompt) return res.status(400).json({ error: 'prompt is required' });
  const settings = validateSettings(req.body?.settings);
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.flushHeaders();
  const emit = (e: PipelineEvent) => res.write(`data: ${JSON.stringify(e)}\n\n`);
  try {
    const exploration = await runExploration(prompt, settings, emit);
    emit({ type: 'done', exploration });
  } catch (e) {
    emit({ type: 'error', error: (e as Error).message });
  }
  res.end();
});

// Process 2
app.post('/api/evaluate', async (req, res) => {
  const ex = explorations.get(String(req.body?.roundId));
  if (!ex) return res.status(404).json({ error: 'unknown round — regenerate' });
  const keywords: string[] = Array.isArray(req.body?.keywords) ? req.body.keywords.map(String) : [];
  try {
    res.json(await evaluateImages(ex, keywords));
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

const dist = path.resolve('dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
