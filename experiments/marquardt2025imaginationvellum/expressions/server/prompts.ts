// One prompt per model operation. Each prompt is built only from the request record composed by the
// preceding tool step (the representations of the preceding state in the design).
import type {
  GenerateKind, ModifyKind, GenerationRequest, PromptRequest, TransformRequest, VariationRequest,
  StyleRequest, LensRequest, RemixRequest, RedrawRequest, LocalTag,
} from '../src/types.ts';

export const SKETCHER_SYSTEM = `You are model_1, a sketch artist that draws by writing SVG code.
Rules for every answer:
- Output exactly one <svg> element and nothing else: no prose, no markdown fences.
- Use xmlns="http://www.w3.org/2000/svg" and the viewBox you are asked for (default "0 0 256 256").
- Draw like a confident hand sketch: mostly strokes (path, line, polyline, circle, ellipse), stroke-linecap="round", fill="none" unless the style asks for color fills.
- Default ink is #222 on a transparent background. Do not draw a background rectangle or a frame.
- No <text>, <image>, <script>, <foreignObject>, external links, or CSS animations.
- Keep it under about 6000 characters; prefer 15–60 elements.`;

const tags = (t: string[]) => (t.length ? t.join(', ') : '(none)');

export function generatePrompt(kind: GenerateKind, req: GenerationRequest | PromptRequest): string {
  switch (kind) {
    case 'region': {
      const r = req as GenerationRequest;
      const h = Math.round(256 / Math.max(0.25, Math.min(4, r.aspect)));
      return `Turn this rough human sketch into a finished drawing in the style "${r.style}".
Keep the composition, the positions and the proportions of the rough strokes; interpret what they depict and draw it properly.
Use viewBox "0 0 256 ${h}".

Rough sketch (strokes already scaled to the same viewBox):
${r.strokesSvg}`;
    }
    case 'semantic':
      return `Draw a single sketch for this point on a semantic path across a concept canvas.
${(req as PromptRequest).prompt}
The drawing should visibly blend the weighted concepts in proportion to their weights: higher weight concepts dominate the subject, low weight concepts appear as features, textures or accessories.`;
    case 'stamp':
      return `Draw one compact sketch, like a rubber stamp, to place on a canvas.
${(req as PromptRequest).prompt}
Center the subject and leave a little empty margin.`;
  }
}

export function modifyPrompt(kind: ModifyKind, req: unknown): string {
  switch (kind) {
    case 'transform': {
      const r = req as TransformRequest;
      const targets = r.targets.map((t) => `${t.tag} (${Math.round(t.weight * 100)}%)`).join(', ') || '(no nearby concepts)';
      return `Transform the source sketch toward these target concepts: ${targets}.
Overall canvas theme: ${tags(r.globalTags)}.
Transformation strength: ${Math.round(r.progress * 100)}% (0% = unchanged source, 100% = fully becomes the targets while keeping a recognisable trace of the source's pose and composition).
Keep the source's viewBox.

Source sketch:
${r.sourceSvg}`;
    }
    case 'variation': {
      const r = req as VariationRequest;
      return `Draw variation #${r.index + 1} of the source sketch.
Variation degree: ${Math.round(r.degree * 100)}% (low = same subject and layout with small changes in details and line; high = same subject idea but freely re-imagined pose, composition and features).
Make this variation clearly different from other variations of the same degree. Keep the source's viewBox.

Source sketch:
${r.sourceSvg}`;
    }
    case 'style': {
      const r = req as StyleRequest;
      const ang = r.angularity > 0.5 ? 'angular, straight, sharp-cornered strokes' : 'smooth, flowing, curved strokes';
      const den = r.density > 0.5 ? 'dense: heavier lines, hatching and shading' : r.density < -0.5 ? 'sparse: minimal, few light lines' : 'moderate line density';
      return `Redraw the source sketch with the same subject and composition but a changed drawing style.
Target style: ${ang} (angularity ${r.angularity.toFixed(2)}); ${den} (density ${r.density.toFixed(2)}).
Style intensity: ${Math.round(r.intensity * 100)}% (how far to move from the source's current style toward the target style).
Keep the source's viewBox.

Source sketch:
${r.sourceSvg}`;
    }
    case 'lens': {
      const r = req as LensRequest;
      const local = r.localTags.map((t) => `"${t.text}" at ${t.where}`).join('; ') || '(none)';
      return `You are looking through a lens at one region of a canvas. Re-imagine the content in this region as a single coherent, more detailed drawing.
Keep the layout of what is there (strokes and sketches) but resolve it into a finished sketch informed by the concepts.
Global concepts: ${tags(r.globalTags)}.
Local concepts in or near the region: ${local}.
Keep the region's viewBox exactly.

Region content:
${r.regionSvg}`;
    }
    case 'remix': {
      const r = req as RemixRequest;
      return `A person cut ${r.partCount} parts out of different sketches and arranged them into a collage.
Redraw the collage as one coherent new sketch: unify line style, join the parts naturally, fill gaps, keep the arrangement and the recognisable features of each part.
Keep the collage's viewBox.

Collage:
${r.compositeSvg}`;
    }
    case 'redraw': {
      const r = req as RedrawRequest;
      return `A person edited a generated sketch by drawing over it. Their edit strokes are drawn in blue (#1e6bff); the original sketch is in other colors.
Redraw the sketch so it incorporates the edits as intended (added parts, changed contours, corrections), in the original sketch's style and ink color. Do not draw anything in blue.
Keep the viewBox.

Edited sketch:
${r.editedSvg}`;
    }
  }
}

// ---- model_2: tag expansion (P13) ----
export const EXPANDER_SYSTEM = `You are model_2, a prompt writer for a sketching tool. Expand short concept tags into one rich, concrete visual description (2–4 sentences) that a sketch artist could draw from. Mention subjects, setting, mood and notable visual details. Output only the description text.`;

export function expandPrompt(globalTags: string[], localTags: Pick<LocalTag, 'text'>[]): string {
  return `Global tags (apply to the whole canvas): ${tags(globalTags)}
Local tags (placed on parts of the canvas): ${tags(localTags.map((t) => t.text))}`;
}

// ---- model_3: sketch analysis (P14) ----
export const ANALYST_SYSTEM = `You are model_3, a drawing analyst. Given SVG code of a sketch, describe what it depicts. Output 2–4 short plain-text lines: what the subject is, its main parts and composition, and the drawing style. No markdown.`;

export function analyzePrompt(svg: string): string {
  return `Sketch SVG:\n${svg}`;
}
