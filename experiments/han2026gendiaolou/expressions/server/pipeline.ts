import { z } from 'zod';
import { callModel } from './llm';
import { heritageKnowledge, knowledgeAsText } from '../shared/heritage';
import { sceneById } from '../shared/scenes';
import { authenticityRules, findViolations } from '../shared/rules';
import { DIAOLOU_GROUP, DIAOLOU_ID } from '../shared/diaolou';
import { CANVAS, composeImageSvg } from '../shared/compose';
import type {
  AuthenticityRule,
  CategoryDescription,
  GeneratedImage,
  HistoricalScene,
  RevisedPrompt,
  SceneSettings,
  SynthesisRequest,
} from '../shared/types';

const rulesText = (rules: AuthenticityRule[]) => rules.map((r) => `${r.id} (${r.aspect}): ${r.rule}`).join('\n');
const settingsText = (s: SceneSettings) =>
  Object.entries(s).map(([k, v]) => `${k}: ${v}`).join('\n');

const RENDERING_DESCRIPTION =
  'Base diaolou rendering: a Kaiping residential tower with a plain cream concrete shaft of five storeys, small steel-shuttered windows and gun slits, a steel door, ' +
  'a cornice, an arcaded loggia storey with four arches, two corbelled corner turrets (swallow nests), a balustrade, and a rooftop pavilion with a small golden dome.';

// ───────────────────────── Process 1 ─────────────────────────

/** [tool_1 select]: retrieve section_content_1 and historical_scene_1 for section_1. */
export function tool1SelectSection(sectionId: string): { sectionContent: string; title: string; historicalScene: HistoricalScene } {
  const section = heritageKnowledge.find((s) => s.id === sectionId);
  if (!section) throw new Error(`Unknown section: ${sectionId}`);
  const historicalScene = sceneById(section.sceneId);
  if (!historicalScene) throw new Error(`No scene for section: ${sectionId}`);
  return { sectionContent: section.text, title: section.title, historicalScene };
}

/** [model_1 generate]~: narration_1 from section_content_1 + historical_scene_1. */
export async function model1Narrate(sectionContent: string, scene: Pick<HistoricalScene, 'title' | 'year'>): Promise<string> {
  const out = await callModel({
    role: 'model_1',
    system:
      'You are a warm, knowledgeable village guide in Kaiping, Guangdong, narrating an illustrated historical scene for visitors of a heritage exhibition. ' +
      'Use only facts from the provided section text; you may describe the illustrated moment vividly but do not invent names, dates or numbers.',
    user:
      `Section text:\n${sectionContent}\n\nIllustrated scene: "${scene.title}" (${scene.year}).\n\n` +
      'Write a narration of 90–140 words in the second person ("Imagine you are standing…") that brings the scene to life and explains the history. Return JSON {"narration": string}.',
    schema: z.object({ narration: z.string().min(20) }),
    jsonSchema: { type: 'object', properties: { narration: { type: 'string' } }, required: ['narration'] },
  });
  return out.narration.trim();
}

// ───────────────────────── Process 2 ─────────────────────────

/** [model_1 generate]~: answer_1 from heritage_knowledge_1 + question_1. */
export async function model1Answer(question: string): Promise<{ answer: string; sources: string[] }> {
  const ids = heritageKnowledge.map((s) => s.id);
  const out = await callModel({
    role: 'model_1',
    system:
      'You answer visitors\' questions about the Kaiping diaolou. Ground every statement in the provided heritage knowledge. ' +
      'If the knowledge does not cover the question, say so plainly and answer only what it supports. Be concise (under 150 words).',
    user: `Heritage knowledge:\n${knowledgeAsText()}\n\nQuestion: ${question}\n\nReturn JSON {"answer": string, "sources": [section ids in brackets that support the answer]}.`,
    schema: z.object({ answer: z.string().min(1), sources: z.array(z.string()) }),
    jsonSchema: {
      type: 'object',
      properties: { answer: { type: 'string' }, sources: { type: 'array', items: { type: 'string' } } },
      required: ['answer', 'sources'],
    },
  });
  return { answer: out.answer.trim(), sources: out.sources.filter((s) => ids.includes(s)) };
}

// ───────────────────────── Process 3 / 4 ─────────────────────────

export const DESCRIPTION_CATEGORIES = [
  'Landscape',
  'Architecture',
  'People and activity',
  'Light and atmosphere',
  'Composition',
  'Artistic style',
] as const;

interface CreationContext {
  settings: SceneSettings;
  idea: string;
  rules?: AuthenticityRule[];
}

/** [model_1 match]: idea_1 + scene_settings_1 (+ knowledge, rules, rendering) → category_descriptions_1*. */
export async function model1Match({ settings, idea, rules = authenticityRules }: CreationContext): Promise<CategoryDescription[]> {
  const out = await callModel({
    role: 'model_1',
    system:
      'You help visitors imagine scenes featuring a Kaiping diaolou. You match a free-text idea and chosen scene settings onto a fixed set of descriptive categories, ' +
      'grounded in the heritage knowledge and respecting the authenticity rules.',
    user:
      `Heritage knowledge:\n${knowledgeAsText()}\n\nAuthenticity rules:\n${rulesText(rules)}\n\n${RENDERING_DESCRIPTION}\n\n` +
      `Scene settings:\n${settingsText(settings)}\n\nIdea: ${idea}\n\n` +
      `For each category in ${JSON.stringify(DESCRIPTION_CATEGORIES)} write one sentence (max 35 words) describing what the scene should show for that category. ` +
      'Return JSON {"categories": [{"category": string, "description": string}]} in that order.',
    schema: z.object({ categories: z.array(z.object({ category: z.string(), description: z.string().min(1) })) }),
    jsonSchema: {
      type: 'object',
      properties: {
        categories: {
          type: 'array',
          items: {
            type: 'object',
            properties: { category: { type: 'string', enum: [...DESCRIPTION_CATEGORIES] }, description: { type: 'string' } },
            required: ['category', 'description'],
          },
        },
      },
      required: ['categories'],
    },
  });
  // keep only the fixed categories, one each, in canonical order
  return DESCRIPTION_CATEGORIES.flatMap((c) => {
    const hit = out.categories.find((x) => x.category.toLowerCase() === c.toLowerCase());
    return hit ? [{ category: c, description: hit.description.trim() }] : [];
  });
}

/** [model_1 expand]~: idea_1 + category_descriptions_1* (+ context) → draft_prompt_1. */
export async function model1Expand(ctx: CreationContext & { categoryDescriptions: CategoryDescription[] }): Promise<string> {
  const out = await callModel({
    role: 'model_1',
    system: 'You write rich, concrete image prompts for illustrations featuring a Kaiping diaolou.',
    user:
      `Heritage knowledge:\n${knowledgeAsText()}\n\nAuthenticity rules:\n${rulesText(ctx.rules ?? authenticityRules)}\n\n${RENDERING_DESCRIPTION}\n\n` +
      `Scene settings:\n${settingsText(ctx.settings)}\n\nIdea: ${ctx.idea}\n\nCategory descriptions:\n` +
      ctx.categoryDescriptions.map((c) => `- ${c.category}: ${c.description}`).join('\n') +
      '\n\nExpand these into one image prompt of 70–120 words: subject, setting, people, light, composition and style. Return JSON {"prompt": string}.',
    schema: z.object({ prompt: z.string().min(20) }),
    jsonSchema: { type: 'object', properties: { prompt: { type: 'string' } }, required: ['prompt'] },
  });
  return out.prompt.trim();
}

/**
 * [model_1 modify]~: draft_prompt_1 (or the human's prompt_2) → prompt_1, revised to satisfy authenticity_rules_1.
 * Rules are enforced in code too: forbidden terms trigger one corrective retry and are reported if they persist.
 */
export async function model1Modify(args: { draftPrompt: string; settings: SceneSettings; rules?: AuthenticityRule[] }): Promise<RevisedPrompt> {
  const rules = args.rules ?? authenticityRules;
  const ask = async (prompt: string, extra: string) =>
    callModel({
      role: 'model_1',
      system:
        'You are a heritage authenticity reviewer. You revise image prompts so they respect every authenticity rule for depicting Kaiping diaolou, ' +
        'while keeping the author\'s creative intent and scene settings. Change as little as necessary.',
      user:
        `Heritage knowledge:\n${knowledgeAsText()}\n\nAuthenticity rules:\n${rulesText(rules)}\n\n${RENDERING_DESCRIPTION}\n\n` +
        `Scene settings:\n${settingsText(args.settings)}\n\nPrompt to review:\n${prompt}\n\n${extra}` +
        'Return JSON {"prompt": revised prompt, "changes": [{"ruleId": "R1".."R6", "note": what you changed and why}]}. Use an empty changes list if nothing needed changing.',
      schema: z.object({ prompt: z.string().min(10), changes: z.array(z.object({ ruleId: z.string(), note: z.string() })) }),
      jsonSchema: {
        type: 'object',
        properties: {
          prompt: { type: 'string' },
          changes: {
            type: 'array',
            items: { type: 'object', properties: { ruleId: { type: 'string' }, note: { type: 'string' } }, required: ['ruleId', 'note'] },
          },
        },
        required: ['prompt', 'changes'],
      },
    });
  let out = await ask(args.draftPrompt, '');
  let violations = findViolations(out.prompt, rules);
  if (violations.length) {
    const retry = await ask(out.prompt, `The prompt still contains forbidden terms: ${violations.join('; ')}. Remove or rephrase them.\n\n`);
    out = { prompt: retry.prompt, changes: [...out.changes, ...retry.changes] };
    violations = findViolations(out.prompt, rules);
  }
  return { prompt: out.prompt.trim(), changes: out.changes, violations };
}

/** [tool_2 compose]: prompt_1 + settings + rules + confirmation → synthesis_request_1. */
export function tool2Compose(args: { prompt: string; settings: SceneSettings; rules?: AuthenticityRule[]; count?: number; confirmed: boolean }): SynthesisRequest {
  if (!args.confirmed) throw new Error('The prompt must be confirmed before composing a synthesis request');
  const violations = findViolations(args.prompt, args.rules ?? authenticityRules);
  if (violations.length) throw new Error(`Prompt violates authenticity rules: ${violations.join('; ')}`);
  const count = Math.min(4, Math.max(1, Math.round(args.count ?? 3)));
  return {
    prompt: args.prompt,
    settings: args.settings,
    rules: (args.rules ?? authenticityRules).map((r) => ({ id: r.id, rule: r.rule })),
    renderingId: DIAOLOU_ID,
    count,
    seeds: Array.from({ length: count }, () => Math.floor(Math.random() * 1e6)),
    canvas: CANVAS,
  };
}

const PaintingSchema = z.object({
  title: z.string(),
  caption: z.string(),
  defs: z.string().default(''),
  background: z.string().min(20),
  foreground: z.string().default(''),
  tower: z.object({
    x: z.number(),
    y: z.number(),
    scale: z.number(),
    tint: z.string(),
    tintStrength: z.number(),
  }),
});

const VARIATIONS = ['a faithful, balanced composition', 'a bolder, more atmospheric interpretation', 'an unusual viewpoint or framing', 'a quiet, intimate detail-rich take'];

/** [model_2 modify]~: synthesis_request_1 + diaolou_rendering_1 → images_1*. */
export async function model2Modify(req: SynthesisRequest): Promise<GeneratedImage[]> {
  const jobs = req.seeds.map(async (seed, i): Promise<GeneratedImage> => {
    const p = await callModel({
      role: 'model_2',
      timeoutMs: 360_000,
      system:
        'You are an illustrator who paints with SVG. You place an existing, fixed drawing of a Kaiping diaolou into a new scene. ' +
        'You may paint the scene around the tower and choose its placement, scale and a light colour wash, but you never redraw or alter the tower itself. ' +
        'Output compact, valid SVG elements only (rect, circle, ellipse, path, polygon, line, text, g, linearGradient, radialGradient, filter). No scripts, images or external references.',
      user:
        `Canvas: ${req.canvas.width}×${req.canvas.height}px.\n` +
        `The tower drawing (local 160×480, base at y=480) is inserted by the system:\n${DIAOLOU_GROUP}\n\n` +
        `Synthesis request:\n${JSON.stringify({ prompt: req.prompt, settings: req.settings, rules: req.rules }, null, 1)}\n\n` +
        `Variation ${i + 1} of ${req.count} (seed ${seed}): aim for ${VARIATIONS[i % VARIATIONS.length]}.\n\n` +
        'Return JSON with:\n' +
        '- "title": short title; "caption": one sentence describing the image\n' +
        '- "defs": gradient/filter definitions (may be empty)\n' +
        '- "background": SVG elements painted behind the tower covering the full canvas (sky, land, village, water…)\n' +
        '- "foreground": SVG elements in front of the tower (people, plants, rain, mist…), may be empty\n' +
        '- "tower": {"x": centre x, "y": base y on the canvas, "scale": 0.35–1.15, "tint": "#rrggbb" for the light, "tintStrength": 0–0.5}\n' +
        'Express the chosen style through colour palette and shapes. Keep the total SVG under 9000 characters.',
      schema: PaintingSchema,
      jsonSchema: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          caption: { type: 'string' },
          defs: { type: 'string' },
          background: { type: 'string' },
          foreground: { type: 'string' },
          tower: {
            type: 'object',
            properties: { x: { type: 'number' }, y: { type: 'number' }, scale: { type: 'number' }, tint: { type: 'string' }, tintStrength: { type: 'number' } },
            required: ['x', 'y', 'scale', 'tint', 'tintStrength'],
          },
        },
        required: ['title', 'caption', 'background', 'tower'],
      },
    });
    return {
      id: `img-${seed}`,
      title: p.title,
      caption: p.caption,
      seed,
      svg: composeImageSvg({ defs: p.defs, background: p.background, foreground: p.foreground, tower: p.tower }),
    };
  });
  const settled = await Promise.allSettled(jobs);
  const images = settled.flatMap((s) => (s.status === 'fulfilled' ? [s.value] : []));
  if (!images.length) {
    const firstErr = settled.find((s) => s.status === 'rejected') as PromiseRejectedResult | undefined;
    throw firstErr?.reason ?? new Error('No images generated');
  }
  return images;
}
