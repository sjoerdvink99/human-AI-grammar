// Model operations of the design. One prompt per operation, built only from the
// representations present in the state that precedes the step.
import { callModel } from './llm.js';

const clip = (s, n) => (s.length > n ? s.slice(0, n) + ' …[truncated]' : s);

/** notebook_cells -> text the model can read (images become placeholders). */
export function cellsToText(cells, { sourceLimit = 1200, outputLimit = 400 } = {}) {
  return cells
    .map((c) => {
      const parts = [`### cell ${c.id} (${c.type}, #${c.index + 1})`, clip(c.source || '', sourceLimit)];
      for (const o of c.outputs || []) {
        if (o.kind === 'image') parts.push('[output: image/figure]');
        else if (o.kind === 'html') parts.push('[output: html table]\n' + clip(o.text || '', outputLimit));
        else parts.push('[output]\n' + clip(o.data || '', outputLimit));
      }
      return parts.join('\n');
    })
    .join('\n\n');
}

export function outlineToText(outline, depth = 0) {
  return (outline.children || [])
    .map((n) => `${'  '.repeat(depth)}- ${n.title}\n${outlineToText(n, depth + 1)}`)
    .join('');
}

const asStringArray = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim()) : []);

// ---------- Process 1: [model extract]~ notebook_cells -> cell_keywords ----------
export async function extractCellKeywords(cells) {
  const out = await callModel({
    system:
      'You label cells of a computational notebook. For every cell give one short keyword phrase (1-4 words) naming what the cell does or says, e.g. "load sales data", "missing values", "bar chart by region".',
    prompt: `Notebook cells:\n\n${cellsToText(cells, { sourceLimit: 600, outputLimit: 200 })}\n\nReturn JSON: {"keywords": {"<cell id>": "<keyword phrase>", ...}} with an entry for every cell id.`,
  });
  const ids = new Set(cells.map((c) => c.id));
  const result = {};
  for (const [id, kw] of Object.entries(out.keywords || {})) {
    if (ids.has(id) && typeof kw === 'string' && kw.trim()) result[id] = kw.trim().split(/\s+/).slice(0, 5).join(' ');
  }
  return result;
}

// ---------- Process 3: [model extract]~ cells + outline -> candidate_topics ----------
export async function extractCandidateTopics(cells, outline) {
  const out = await callModel({
    system:
      'You help a data scientist turn a notebook into a presentation. Extract topics from the notebook that could become slides or outline sections. Topics are short titles (2-8 words).',
    prompt: `Notebook cells:\n\n${cellsToText(cells)}\n\nCurrent outline:\n${outlineToText(outline) || '(empty)'}\n\nList 6-12 distinct candidate topics grounded in the notebook content. Prefer topics not already in the outline. Return JSON: {"topics": ["...", ...]}`,
  });
  return [...new Set(asStringArray(out.topics))].slice(0, 12);
}

// ---------- Process 3: [model select] candidate_topics + request -> suggested_topics ----------
export async function selectSuggestedTopics(cells, outline, candidates, request) {
  const count = Math.max(1, Math.min(5, Number(request.count) || 3));
  const where = request.positionTitle ? `under the outline section "${request.positionTitle}"` : 'as a new top-level section';
  const out = await callModel({
    system: 'You choose, from a fixed list of candidate topics, the ones that best fit a request. You must copy topics verbatim from the list; never invent new ones.',
    prompt: `Notebook cells (for context):\n\n${cellsToText(cells, { sourceLimit: 400, outputLimit: 150 })}\n\nCurrent outline:\n${outlineToText(outline) || '(empty)'}\n\nCandidate topics:\n${candidates.map((t, i) => `${i + 1}. ${t}`).join('\n')}\n\nRequest: the user wants to add a topic ${where}.${request.focus ? ` Focus: ${request.focus}.` : ''}\nChoose up to ${count} candidates, best first. Return JSON: {"selected": ["<candidate copied verbatim>", ...]}`,
  });
  // selection must refer into candidate_topics: enforce it here, not only in the prompt
  const norm = (s) => s.toLowerCase().replace(/\s+/g, ' ').trim();
  const byNorm = new Map(candidates.map((c) => [norm(c), c]));
  const picked = asStringArray(out.selected).map((s) => byNorm.get(norm(s))).filter(Boolean);
  return [...new Set(picked)].slice(0, count);
}

// ---------- Process 4: [model match] outline_units + cells -> cell_matches + relevance_scores ----------
export async function matchCells(cells, outline, units) {
  const out = await callModel({
    system:
      'You link slides of a presentation outline to the notebook cells that provide their content. Score relevance from 0 (unrelated) to 1 (the slide is about exactly this cell).',
    prompt: `Notebook cells:\n\n${cellsToText(cells, { sourceLimit: 700, outputLimit: 200 })}\n\nFull outline:\n${outlineToText(outline)}\n\nSlides to fill (one per unit):\n${units.map((u) => `- ${u.unitId}: ${u.path.join(' > ')}`).join('\n')}\n\nFor every unit choose 1-4 supporting cells (fewer is better than weak matches). Return JSON: {"matches": [{"unitId": "...", "cells": [{"cellId": "...", "score": 0.0}]}]}`,
  });
  const ids = new Set(cells.map((c) => c.id));
  const unitIds = new Set(units.map((u) => u.unitId));
  const result = {};
  for (const m of out.matches || []) {
    if (!unitIds.has(m.unitId)) continue;
    const seen = new Set();
    result[m.unitId] = (m.cells || [])
      .filter((c) => ids.has(c.cellId) && !seen.has(c.cellId) && seen.add(c.cellId))
      .map((c) => ({ cellId: c.cellId, score: Math.max(0, Math.min(1, Number(c.score) || 0)) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 4);
  }
  for (const u of units) result[u.unitId] ||= [];
  return result;
}

// ---------- Processes 4, 5, 8: [model translate]~ cells (+ unit) -> bullet_points ----------
export async function translateBullets(cells, { title, path, options = {} }) {
  const max = Math.max(1, Math.min(8, Number(options.maxBullets) || 4));
  const style = options.style === 'detailed' ? 'complete sentences, up to 25 words each' : 'terse phrases, at most 12 words each';
  const audience = options.audience ? `Audience: ${options.audience}.` : '';
  const wantTitle = !title;
  const out = await callModel({
    system: 'You write presentation slide text from computational notebook cells. Only state what the cells show; do not invent numbers.',
    prompt: `${title ? `Slide title: ${title}\nPosition in outline: ${(path || [title]).join(' > ')}\n` : ''}${audience}\nSource cells:\n\n${cellsToText(cells, { sourceLimit: 1500, outputLimit: 600 })}\n\nWrite at most ${max} bullet points, ${style}.${wantTitle ? ' Also propose a slide title of at most 8 words.' : ''} Return JSON: {${wantTitle ? '"title": "...", ' : ''}"bullets": ["...", ...]}`,
  });
  const bullets = asStringArray(out.bullets).slice(0, max);
  if (!bullets.length) throw new Error('model returned no bullet points');
  return { bullets, title: wantTitle ? String(out.title || 'New slide').trim() : title };
}
