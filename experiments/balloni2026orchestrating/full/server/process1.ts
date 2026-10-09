// Process 1 — Multi-view generation and evaluation: the model steps.
import type { MetaPrompt, OptimizedPrompt, Question, QuestionGraph, View, ViewAnswers, ViewPrompt, Viewpoint } from '../shared/types';
import { VIEWPOINTS, VIEWPOINT_SPECS } from '../shared/types';
import { TILE, dataUrlToBuffer, pngToDataUrl, svgToPng } from './images';
import { callModel } from './model';

const viewpointList = VIEWPOINTS.map((v) => `- ${v} (${VIEWPOINT_SPECS[v].label}, azimuth ${VIEWPOINT_SPECS[v].azimuth}°, elevation ${VIEWPOINT_SPECS[v].elevation}°): ${VIEWPOINT_SPECS[v].hint}`).join('\n');

const perViewpoint = (item: object) => ({
  type: 'array',
  minItems: 6,
  maxItems: 6,
  items: { type: 'object', properties: { viewpoint: { type: 'string', enum: [...VIEWPOINTS] }, ...item }, required: ['viewpoint', ...Object.keys(item)] },
});

function byViewpoint<T extends { viewpoint: Viewpoint }>(items: T[], what: string): T[] {
  return VIEWPOINTS.map((v) => {
    const it = items.find((x) => x.viewpoint === v);
    if (!it) throw new Error(`${what}: model returned nothing for viewpoint "${v}"`);
    return it;
  });
}

/**
 * [model_1 generate]~ : reference_image + description → views (six fixed viewpoints).
 * Stand-in for a multi-view diffusion model: the model draws six mutually consistent SVG renderings, which are rasterised.
 */
export async function generateViews(referenceImage: string, description: string): Promise<View[]> {
  if (!description.trim()) throw new Error('description is required');
  const ref = dataUrlToBuffer(referenceImage);
  const out = await callModel<{ views: { viewpoint: Viewpoint; svg: string }[] }>({
    role: 'model_1 generate',
    system:
      'You are a multi-view image generator. You render ONE object from six fixed camera viewpoints so the six images are geometrically and visually consistent, like turntable renders for 3D reconstruction.',
    prompt: `Reference image: reference.${ref.ext}
Description: """${description}"""

Draw the object shown in the reference image, as described, from each of these six viewpoints:
${viewpointList}

Rules:
- Each view is a standalone SVG document with viewBox="0 0 ${TILE} ${TILE}" and a plain white (#ffffff) background rect.
- The object is centred, fills ~70% of the frame, same scale in every view, no ground plane, no text, no labels.
- Keep shapes, proportions, colours and materials identical across views; use simple shading (gradients allowed) to convey 3D form.
- Show exactly what is visible from that viewpoint: hidden parts must not appear, parts on the far side must be occluded.
- Use only basic SVG elements (rect, circle, ellipse, path, polygon, line, g, linearGradient, radialGradient). No images, scripts or text.
Return all six views.`,
    schema: { type: 'object', properties: { views: perViewpoint({ svg: { type: 'string' } }) }, required: ['views'] },
    images: [{ name: `reference.${ref.ext}`, data: ref.data }],
    timeoutMs: 600_000,
  });
  return byViewpoint(out.views, 'model_1 generate').map((v) => ({
    viewpoint: v.viewpoint,
    png: pngToDataUrl(svgToPng(v.svg, TILE, TILE, '#ffffff')),
  }));
}

/**
 * [model_2 extract]~ : description (+ fixed viewpoints) → view_prompts.
 * The language model does not see the images; it derives per-view expectations from the description.
 */
export async function extractViewPrompts(description: string): Promise<ViewPrompt[]> {
  const out = await callModel<{ viewPrompts: ViewPrompt[] }>({
    role: 'model_2 extract',
    system: 'You are a language model that reasons about what parts of a described 3D object are visible from given camera viewpoints.',
    prompt: `Object description: """${description}"""

For each viewpoint below, write a short description (1–3 sentences) of what SHOULD be visible in an image of this object taken from that viewpoint: which parts, their colours/materials, and where they are in the frame. Only mention details that would actually be visible from that angle.

Viewpoints:
${viewpointList}`,
    schema: { type: 'object', properties: { viewPrompts: perViewpoint({ prompt: { type: 'string' } }) }, required: ['viewPrompts'] },
  });
  return byViewpoint(out.viewPrompts, 'model_2 extract');
}

/** Keep only well-formed DSG questions: unique ids, dependencies on earlier questions only (acyclic). */
export function validateGraph(viewpoint: Viewpoint, questions: Question[]): QuestionGraph {
  const seen = new Set<string>();
  const clean: Question[] = [];
  for (const q of questions) {
    const id = String(q.id).trim();
    if (!id || seen.has(id) || !q.question?.trim()) continue;
    clean.push({ id, question: q.question.trim(), dependsOn: (q.dependsOn ?? []).filter((d) => seen.has(d)) });
    seen.add(id);
  }
  if (!clean.length) throw new Error(`model_2 decompose: no valid questions for ${viewpoint}`);
  return { viewpoint, questions: clean };
}

/**
 * [model_2 decompose]~ : view_prompts → question_graphs (Davidsonian-scene-graph style yes/no questions with dependencies).
 */
export async function decomposeQuestions(viewPrompts: ViewPrompt[]): Promise<QuestionGraph[]> {
  const out = await callModel<{ graphs: { viewpoint: Viewpoint; questions: Question[] }[] }>({
    role: 'model_2 decompose',
    system: 'You decompose image descriptions into atomic yes/no verification questions arranged as a dependency graph (Davidsonian scene graph).',
    prompt: `For each view description below, write 4–8 atomic yes/no questions that check an image against it.
- First ask about the existence of each entity/part ("Is there a handle?"), then about its attributes, colours, positions and relations.
- Each question has an id (q1, q2, … unique within the view) and dependsOn: ids of earlier questions that must be "yes" for it to make sense (e.g. "Is the handle red?" depends on "Is there a handle?").
- A "yes" answer must always mean the image matches the description.

${viewPrompts.map((p) => `[${p.viewpoint}] ${p.prompt}`).join('\n')}`,
    schema: {
      type: 'object',
      properties: {
        graphs: perViewpoint({
          questions: {
            type: 'array',
            minItems: 1,
            items: {
              type: 'object',
              properties: { id: { type: 'string' }, question: { type: 'string' }, dependsOn: { type: 'array', items: { type: 'string' } } },
              required: ['id', 'question', 'dependsOn'],
            },
          },
        }),
      },
      required: ['graphs'],
    },
  });
  return byViewpoint(out.graphs, 'model_2 decompose').map((g) => validateGraph(g.viewpoint, g.questions));
}

/**
 * [model_3 evaluate] : views + question_graphs → answers. One vision-language call per view, run in parallel.
 */
export async function answerQuestions(views: View[], graphs: QuestionGraph[]): Promise<ViewAnswers[]> {
  return Promise.all(
    graphs.map(async (g) => {
      const view = views.find((v) => v.viewpoint === g.viewpoint);
      if (!view) throw new Error(`no view for ${g.viewpoint}`);
      const out = await callModel<{ answers: { id: string; answer: 'yes' | 'no' }[] }>({
        role: `model_3 evaluate (${g.viewpoint})`,
        system: 'You are a strict visual question answering model. Answer only from what is visible in the image.',
        prompt: `This image shows an object from the ${VIEWPOINT_SPECS[g.viewpoint].label} viewpoint. Answer each question with "yes" or "no" based strictly on the image.

${g.questions.map((q) => `${q.id}: ${q.question}`).join('\n')}`,
        schema: {
          type: 'object',
          properties: {
            answers: {
              type: 'array',
              items: { type: 'object', properties: { id: { type: 'string' }, answer: { type: 'string', enum: ['yes', 'no'] } }, required: ['id', 'answer'] },
            },
          },
          required: ['answers'],
        },
        images: [{ name: `${g.viewpoint}.png`, data: dataUrlToBuffer(view.png).data }],
      });
      const answers: Record<string, 'yes' | 'no'> = {};
      for (const q of g.questions) answers[q.id] = out.answers.find((a) => a.id === q.id)?.answer === 'yes' ? 'yes' : 'no'; // unanswered → no
      return { viewpoint: g.viewpoint, answers };
    }),
  );
}

/**
 * [model_2 modify]~ : meta_prompts → optimized_prompts. One call per weak view, run in parallel.
 */
export async function optimizePrompts(metaPrompts: MetaPrompt[]): Promise<OptimizedPrompt[]> {
  return Promise.all(
    metaPrompts.map(async (m) => {
      const out = await callModel<{ prompt: string }>({
        role: `model_2 modify (${m.viewpoint})`,
        system: 'You are a prompt engineer for image generation and inpainting models.',
        prompt: m.text,
        schema: { type: 'object', properties: { prompt: { type: 'string' } }, required: ['prompt'] },
      });
      return { viewpoint: m.viewpoint, prompt: out.prompt.trim() };
    }),
  );
}
