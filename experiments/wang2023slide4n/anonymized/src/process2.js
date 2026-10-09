// Process 2: from the cell selection (r5) and the deck spec (r6) to the rendered deck (r19).
// Each step emits a progress event so the UI can show which transformation is running.
import { callModel } from './model.js';
import * as T from '../public/lib/tools.js';

const clip = (s, n) => (s.length > n ? s.slice(0, n) + '\n…' : s);
const JSON_ONLY = 'Reply with a single JSON object and nothing else: no prose, no markdown fences.';

const textOutputs = (outputs, cellIds) => outputs
  .filter((o) => (!cellIds || cellIds.includes(o.cellId)) && (o.kind === 'text' || o.kind === 'table' || o.kind === 'error'))
  .map((o) => `[cell ${o.cellId}] output: ${clip(o.text || o.data.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '), 400)}`)
  .join('\n');

/** [model_1 generate]~ : r6 + r11 + r10 + r7 → r12 storyline */
export async function generateStoryline({ spec, notebookContext, cellContexts, codeCells }) {
  const cells = codeCells.map((c) => {
    const ctx = cellContexts.find((x) => x.cellId === c.cellId)?.text;
    return `[cell ${c.cellId}]\n${ctx ? `Context: ${clip(ctx, 500)}\n` : ''}Code:\n${clip(c.source, 1500)}`;
  }).join('\n\n');
  const raw = await callModel({
    role: 'model_1 storyline',
    system: `You are a presentation planner who turns data-science notebooks into talk storylines. ${JSON_ONLY}`,
    prompt: `Plan a slide storyline for the notebook cells below.

Audience: ${spec.audience}
Purpose: ${spec.purpose}
Tone: ${spec.tone}
Number of slides: ${spec.slideCount} (one title slide plus at most ${spec.slideCount - 1} content sections)

Notebook context:
${notebookContext}

Selected code cells:
${cells}

Group the code cells into sections in an order that tells a coherent story. Every cell id must appear in exactly one section.
Return JSON: {"title": string, "subtitle": string, "sections": [{"heading": string, "goal": string, "cellIds": [string]}]}`,
  });
  return T.validateStoryline(raw, codeCells, spec);
}

/** [model_2 generate]~ : r6 + r11 + r12 + r10 + r9 → r13 narrative */
export async function generateNarrative({ spec, notebookContext, storyline, cellContexts, outputs }) {
  const sections = storyline.sections.map((s, i) => {
    const ctx = s.cellIds.map((id) => cellContexts.find((c) => c.cellId === id)?.text).filter(Boolean).join('\n');
    return `Section ${i + 1}: ${s.heading}\nGoal: ${s.goal}\nNotebook prose:\n${clip(ctx || '(none)', 800)}\nResults:\n${textOutputs(outputs, s.cellIds) || '(no text output)'}`;
  }).join('\n\n');
  const max = T.MAX_BULLETS[spec.detail];
  const raw = await callModel({
    role: 'model_2 narrative',
    system: `You write concise slide text and speaker notes for presentations about data analyses. ${JSON_ONLY}`,
    prompt: `Write the slide text for each section of this storyline.

Audience: ${spec.audience}
Purpose: ${spec.purpose}
Tone: ${spec.tone}
Detail level: ${spec.detail} (at most ${max} bullets per slide, each under 15 words)

Presentation title: ${storyline.title}
Notebook context:
${notebookContext}

${sections}

Return JSON with exactly ${storyline.sections.length} slides in the same order:
{"slides": [{"heading": string, "bullets": [string], "notes": string}]}
"notes" are 2-4 sentences the presenter can say. State findings concretely using the results where available.`,
  });
  return T.validateNarrative(raw, storyline, spec);
}

/** [model_3 generate]~ : r15 + r9 + r14 → r16 explanations */
export async function generateExplanations({ snippets, outputs, slideTexts }) {
  if (!snippets.length) return [];
  const body = snippets.map((s) => {
    const slide = slideTexts.find((t) => t.slideId === s.slideId);
    return `[slide ${s.slideId}] "${slide.heading}"\n${s.code}\n${textOutputs(outputs, s.cellIds)}`;
  }).join('\n\n');
  const raw = await callModel({
    role: 'model_3 explanations',
    system: `You explain code snippets shown on presentation slides in plain language. ${JSON_ONLY}`,
    prompt: `For each code snippet below, write a one or two sentence explanation (under 40 words) of what the code does and why, suitable as a caption under the code on a slide.

${body}

Return JSON: {"explanations": [{"slideId": string, "text": string}]} with one entry per slide id above.`,
  });
  return T.validateExplanations(raw, snippets);
}

/** Runs every transformation of process 2 in order. */
export async function runProcess2({ notebook, selection, spec: rawSpec }, emit) {
  const step = async (name, fn) => {
    emit({ step: name, status: 'running' });
    const data = await fn();
    emit({ step: name, status: 'done', data });
    return data;
  };
  const spec = await step('r6 deckSpec (validated)', () => T.validateSpec(rawSpec));
  const cells = T.extractCells(notebook);
  const graph = T.matchDependencies(cells);
  if (!selection?.cellIds?.length) throw new Error('Select at least one cell first');
  const { codeCells, markdownCells, outputs } = await step('tool extract → r7 codeCells, r8 markdownCells, r9 outputs', () => T.extractSelected(cells, selection));
  if (!codeCells.length) throw new Error('The selection contains no code cells');
  const cellContexts = await step('tool match → r10 cellContexts', () => T.matchContexts(codeCells, markdownCells, graph, cells));
  const notebookContext = await step('tool extract → r11 notebookContext', () => T.extractNotebookContext(cells, markdownCells));
  const storyline = await step('model_1 generate → r12 storyline', () => generateStoryline({ spec, notebookContext, cellContexts, codeCells }));
  const narrative = await step('model_2 generate → r13 narrative', () => generateNarrative({ spec, notebookContext, storyline, cellContexts, outputs }));
  const slideTexts = await step('tool compose → r14 slideTexts', () => T.composeSlideTexts(storyline, narrative));
  const snippets = await step('tool compose → r15 snippets', () => T.composeSnippets(codeCells, slideTexts));
  const explanations = await step('model_3 generate → r16 explanations', () => generateExplanations({ snippets, outputs, slideTexts }));
  const labels = await step('tool assign → r17 layoutLabels', () => T.assignLayouts(slideTexts, snippets, outputs));
  const deckGraph = await step('tool compose → r18 deckGraph', () => T.composeDeckGraph(slideTexts, snippets, explanations, outputs, labels));
  const deck = await step('tool translate → r19 deck', () => T.translateDeck(deckGraph));
  return { deck, slideTexts };
}
