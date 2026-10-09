// Process 1: generate views, then evaluate them with question graphs and optimise per-view prompts.
import type { Answer, ModelName, Project, QuestionGraph, QuestionNode, Step, View } from '../shared/types.ts';
import { callModel } from './model.ts';
import { renderPng, sanitizeSvg } from './svg.ts';
import { filePath, runStep, save, writeFile } from './store.ts';

export const P1_STEPS: Omit<Step, 'status'>[] = [
  { key: 'model_1 generate', label: 'Generate views' },
  { key: 'model_2 extract', label: 'Extract view prompts' },
  { key: 'model_2 decompose', label: 'Decompose into question graphs' },
  { key: 'model_3 evaluate', label: 'Answer questions (VQA)' },
  { key: 'tool_1 evaluate', label: 'Score views' },
  { key: 'tool_1 compose', label: 'Compose meta-prompts' },
  { key: 'model_2 modify', label: 'Optimise prompts' },
];

export function viewGeometry(n: number): { azimuth: number; label: string }[] {
  const names: Record<number, string> = { 0: 'front', 45: 'front-right', 90: 'right side', 135: 'back-right', 180: 'back', 225: 'back-left', 270: 'left side', 315: 'front-left' };
  return Array.from({ length: n }, (_, i) => {
    const azimuth = Math.round((360 / n) * i);
    return { azimuth, label: names[azimuth] ?? `azimuth ${azimuth}°` };
  });
}

const asObj = (v: unknown): Record<string, unknown> => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('expected a JSON object');
  return v as Record<string, unknown>;
};
const asStrings = (v: unknown, n: number, what: string): string[] => {
  if (!Array.isArray(v) || v.length !== n || v.some((s) => typeof s !== 'string' || !s.trim())) throw new Error(`expected ${n} non-empty strings in ${what}`);
  return (v as string[]).map((s) => s.trim());
};

// ---- model_1 generate~ : reference_image + description -> views* ----
export async function generateViews(refImagePath: string, description: string, n: number, model: ModelName): Promise<View[]> {
  const geo = viewGeometry(n);
  return callModel({
    role: 'model_1 generate',
    model,
    images: [refImagePath],
    system:
      'You are a multi-view illustrator. You draw one object as a set of consistent SVG illustrations, one per camera viewpoint, ' +
      'as if a turntable camera circles the object at a slight elevation (about 15 degrees above). Every view shows the same object, ' +
      'same proportions, colours, materials and details, rotated correctly for its azimuth. Plain light background, object centred and filling about 70% of the canvas, ' +
      'flat or gently gradient shading, no text, no labels, no borders.',
    prompt:
      `Reference image: the attached image file.\nDescription of the object: ${description}\n\n` +
      `Draw these ${n} views (azimuth in degrees, 0 = front, increasing clockwise when seen from above):\n` +
      geo.map((g) => `- azimuth ${g.azimuth} (${g.label})`).join('\n') +
      `\n\nEach SVG must have viewBox="0 0 512 512", use single quotes for attribute values, and be self-contained (no external references, no scripts, no text elements).\n` +
      `Return JSON: {"views":[{"azimuth":number,"svg":"<svg ...>...</svg>"}]} with exactly ${n} entries in the order above.`,
    validate: (v) => {
      const views = asObj(v).views;
      if (!Array.isArray(views) || views.length !== n) throw new Error(`expected exactly ${n} views`);
      return views.map((raw, i) => {
        const svg = sanitizeSvg(String(asObj(raw).svg ?? ''));
        return { index: i, azimuth: geo[i].azimuth, label: geo[i].label, svg };
      });
    },
  });
}

// ---- model_2 extract~ : description -> view_prompts* ----
export async function extractViewPrompts(description: string, views: View[], model: ModelName): Promise<string[]> {
  return callModel({
    role: 'model_2 extract',
    model,
    system:
      'You are a prompt engineer for multi-view image generation. Given an object description, you write one prompt per camera viewpoint that states ' +
      'exactly what should be visible from that viewpoint: which parts, their colours, shapes, and spatial arrangement. Omit parts that would be hidden from that side. Each prompt is 1-3 sentences.',
    prompt:
      `Object description: ${description}\n\nViewpoints:\n` +
      views.map((v) => `${v.index}. azimuth ${v.azimuth}° (${v.label})`).join('\n') +
      `\n\nReturn JSON: {"view_prompts":["...", ...]} with exactly ${views.length} strings in viewpoint order.`,
    validate: (v) => asStrings(asObj(v).view_prompts, views.length, 'view_prompts'),
  });
}

// ---- model_2 decompose~ : view_prompt -> question_graph ----
export async function decomposeToQuestionGraph(viewPrompt: string, model: ModelName): Promise<QuestionGraph> {
  return callModel({
    role: 'model_2 decompose',
    model,
    system:
      'You decompose an image prompt into a graph of atomic yes/no verification questions. Each question checks exactly one fact. ' +
      'Entity questions ("Is there a handle?") are roots. Attribute, count and relation questions depend on the entity questions they presuppose ' +
      '(e.g. "Is the handle red?" depends on "Is there a handle?"). Use 4-12 questions.',
    prompt:
      `Prompt: ${viewPrompt}\n\nReturn JSON: {"nodes":[{"id":"q1","question":"...?","category":"entity|attribute|relation|count|other","parents":["q.."]}]}. ` +
      `Parents must refer to earlier ids. No cycles.`,
    validate: (v) => validateGraph(asObj(v).nodes),
  });
}

export function validateGraph(nodesRaw: unknown): QuestionGraph {
  if (!Array.isArray(nodesRaw) || nodesRaw.length < 1 || nodesRaw.length > 20) throw new Error('nodes must be an array of 1-20 questions');
  const seen = new Set<string>();
  const cats = ['entity', 'attribute', 'relation', 'count', 'other'];
  const nodes: QuestionNode[] = nodesRaw.map((r, i) => {
    const o = asObj(r);
    const id = String(o.id ?? `q${i + 1}`);
    const question = String(o.question ?? '').trim();
    if (!question) throw new Error(`question ${id} is empty`);
    const category = (cats.includes(String(o.category)) ? o.category : 'other') as QuestionNode['category'];
    // Keep only parents that refer to earlier nodes: guarantees an acyclic graph.
    const parents = (Array.isArray(o.parents) ? o.parents.map(String) : []).filter((p) => seen.has(p));
    seen.add(id);
    return { id, question, category, parents };
  });
  return { nodes };
}

// ---- model_3 evaluate : view + question_graph -> answers ----
export async function answerQuestions(viewPngPath: string, graph: QuestionGraph, model: ModelName): Promise<Answer[]> {
  return callModel({
    role: 'model_3 evaluate',
    model,
    images: [viewPngPath],
    system:
      'You are a strict visual question answering judge. Look only at the image. Answer each question "yes" only if the image clearly shows it; otherwise "no". Do not guess from context.',
    prompt:
      `Questions:\n${graph.nodes.map((n, i) => `${i + 1}. ${n.question}`).join('\n')}\n\n` +
      `Return JSON: {"answers":["yes"|"no", ...]} with exactly ${graph.nodes.length} answers in order.`,
    validate: (v) => {
      const a = asObj(v).answers;
      if (!Array.isArray(a) || a.length !== graph.nodes.length) throw new Error(`expected ${graph.nodes.length} answers`);
      return a.map((x) => {
        const s = String(x).toLowerCase().trim();
        if (s !== 'yes' && s !== 'no') throw new Error(`answer must be yes or no, got ${x}`);
        return s as Answer;
      });
    },
  });
}

// ---- tool_1 evaluate : answers + question_graph -> score ----
/** A question passes when answered yes and all its parents pass (DSG-style dependency rule). */
export function passedQuestions(graph: QuestionGraph, answers: Answer[]): boolean[] {
  const pass = new Map<string, boolean>();
  return graph.nodes.map((n, i) => {
    const ok = answers[i] === 'yes' && n.parents.every((p) => pass.get(p) === true);
    pass.set(n.id, ok);
    return ok;
  });
}
export function scoreAnswers(graph: QuestionGraph, answers: Answer[]): number {
  const passed = passedQuestions(graph, answers);
  return passed.length ? passed.filter(Boolean).length / passed.length : 0;
}

// ---- tool_1 compose : view_prompt + score (+ failed questions) -> meta_prompt ----
export function composeMetaPrompt(view: View, viewPrompt: string, score: number, graph: QuestionGraph, answers: Answer[]): string {
  const passed = passedQuestions(graph, answers);
  const failed = graph.nodes.filter((_, i) => !passed[i]).map((n) => `- ${n.question}`);
  return [
    `View: azimuth ${view.azimuth}° (${view.label})`,
    `Current prompt: ${viewPrompt}`,
    `Alignment score: ${(score * 100).toFixed(0)}% of ${graph.nodes.length} checks passed.`,
    failed.length ? `Checks the generated image failed:\n${failed.join('\n')}` : 'All checks passed.',
    'Task: rewrite the prompt so that an image generator or editor reliably satisfies the failed checks while keeping everything that already passed. Be concrete about shape, colour, position and visibility from this viewpoint.',
  ].join('\n');
}

// ---- model_2 modify~ : meta_prompts -> optimized_prompts ----
export async function optimizePrompts(metaPrompts: string[], model: ModelName): Promise<string[]> {
  return callModel({
    role: 'model_2 modify',
    model,
    system: 'You are a prompt engineer for multi-view image generation. You rewrite prompts following the instructions you are given. Each rewritten prompt is 1-4 sentences and self-contained.',
    prompt:
      metaPrompts.map((m, i) => `### Item ${i}\n${m}`).join('\n\n') +
      `\n\nReturn JSON: {"optimized_prompts":["...", ...]} with exactly ${metaPrompts.length} strings, one per item, in order.`,
    validate: (v) => asStrings(asObj(v).optimized_prompts, metaPrompts.length, 'optimized_prompts'),
  });
}

/** Write a PNG of a view so a model can look at it. */
export function viewPng(projectId: string, view: View, tag: string): string {
  const name = `${tag}-view${view.index}.png`;
  writeFile(projectId, name, renderPng(view.svg));
  return filePath(projectId, name);
}

export async function runProcess1(p: Project): Promise<void> {
  const s: Step[] = P1_STEPS.map((x) => ({ ...x, status: 'pending' }));
  p.p1 = { status: 'running', steps: s };
  save(p);
  const m = p.model;
  try {
    const views = await runStep(p, s, 'model_1 generate', () => generateViews(filePath(p.id, p.referenceImageFile), p.description, p.numViews, m));
    p.p1.views = views;
    const viewPrompts = await runStep(p, s, 'model_2 extract', () => extractViewPrompts(p.description, views, m));
    p.p1.viewPrompts = viewPrompts;
    const graphs = await runStep(p, s, 'model_2 decompose', () => Promise.all(viewPrompts.map((vp) => decomposeToQuestionGraph(vp, m))));
    p.p1.questionGraphs = graphs;
    const answers = await runStep(p, s, 'model_3 evaluate', () =>
      Promise.all(views.map((v, i) => answerQuestions(viewPng(p.id, v, 'v1'), graphs[i], m))),
    );
    p.p1.answers = answers;
    const scores = await runStep(p, s, 'tool_1 evaluate', () => graphs.map((g, i) => scoreAnswers(g, answers[i])));
    p.p1.scores = scores;
    const metas = await runStep(p, s, 'tool_1 compose', () => views.map((v, i) => composeMetaPrompt(v, viewPrompts[i], scores[i], graphs[i], answers[i])));
    p.p1.metaPrompts = metas;
    p.p1.optimizedPrompts = await runStep(p, s, 'model_2 modify', () => optimizePrompts(metas, m));
    p.p1.status = 'done';
  } catch (e) {
    console.error('process 1 failed', e);
    p.p1.status = 'error';
  }
  save(p);
}
