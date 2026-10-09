// One function per [model …] operation in design.json. Each prompt is built only from the
// representations in the state that precedes the operation.
import { callModel } from './model.js';
import { imagePath } from './store.js';
import {
  CHALLENGE_CATEGORIES, FEEDBACK_DIMENSIONS, FEEDBACK_LEVELS, NEED_CATEGORIES,
  validateChallenges, validateFeedback, validateSuggestions, validateAssignments, validateDrawing,
} from './schemas.js';
import { size, toPixels, cropToFile, compositeDrawing } from './images.js';

const ratingsText = (ratings) =>
  ratings.length ? ratings.map((r) => `- ${r.label}: relevance ${r.rating}/5`).join('\n') : '(no ratings given)';

/** P1 [model extract]: project_brief_1 + site_photo_1 → challenges_1* */
export async function extractChallenges({ project_brief, site_photo_id }) {
  const out = await callModel({
    system: 'You are an urban-planning analyst helping citizens take part in a city participation project.',
    images: [imagePath(site_photo_id)],
    prompt: `Project brief:\n"""${project_brief}"""\n\nLook at the photograph of the location. Identify 3 to 6 concrete potential challenges (problems) visible or likely at this location that are relevant to the project brief.\nReturn {"challenges":[{"label":"short name (max 6 words)","category":one of ${JSON.stringify(CHALLENGE_CATEGORIES)},"description":"one sentence grounded in what is visible"}]}`,
  });
  return validateChallenges(out);
}

/**
 * P1/P2 [model modify]~: (site_photo_1 + edit_region_1 + edit_prompt_1) or (proposal_n + revision_n) → proposal_{n+1}
 * Generative image editing realised as model-authored vector drawing, rasterised by sharp.
 * Swap modifyImage() for a real inpainting model when available.
 */
export async function modifyProposal({ project_brief, challenge_ratings, base_image_id, edit_region, instruction }) {
  const dims = await size(base_image_id);
  const box = toPixels(edit_region, dims);
  return modifyImage({ base_image_id, box, instruction, context: { project_brief, challenge_ratings } });
}

async function modifyImage({ base_image_id, box, instruction, context }) {
  const images = [imagePath(base_image_id)];
  const full = box.left === 0 && box.top === 0;
  if (!full) images.push(imagePath(await cropToFile(base_image_id, box)));
  const out = await callModel({
    system: 'You are a generative image editor for a citizen participation app. You visualise proposed changes to urban spaces by drawing new objects over a photo.',
    images,
    prompt: `Project brief (constraints to respect):\n"""${context.project_brief}"""\nChallenges the citizen considers relevant:\n${ratingsText(context.challenge_ratings)}\n\nRequested change:\n"""${instruction}"""\n\n${full ? `Image 1 is the whole picture (${box.width}x${box.height} px). Draw anywhere in it.` : `Image 1 is the whole photo. Image 2 is the region to edit (${box.width}x${box.height} px) located at x=${box.left}, y=${box.top} in image 1. Draw ONLY within the region; coordinates are relative to the region's top-left corner.`}\nCreate the visual change as a list of SVG shapes painted on top of the picture (canvas size ${box.width}x${box.height}). Use realistic colours matching the scene's lighting and perspective (objects further up are further away and smaller). Use ground-level shapes to cover things that should be removed. Use 10-120 shapes.\nAllowed types: rect, circle, ellipse, polygon, polyline, path, line. Allowed attributes: x y width height cx cy r rx ry points d x1 y1 x2 y2 fill stroke stroke-width opacity fill-opacity stroke-opacity stroke-linecap stroke-linejoin. Colours as hex.\nReturn {"caption":"one sentence describing what was changed","elements":[{"type":"rect","attrs":{"x":0,"y":0,"width":10,"height":10,"fill":"#336633"}}]}`,
  });
  const drawing = validateDrawing(out);
  const image_id = await compositeDrawing(base_image_id, drawing, box);
  return { image_id, caption: drawing.caption };
}

/** P1/P2 [model evaluate]: project_brief_1 + challenge_ratings_1* + proposal_n → feedback_indicators_n* */
export async function evaluateProposal({ project_brief, challenge_ratings, proposal_id }) {
  const out = await callModel({
    system: 'You are a municipal reviewer assessing citizen proposals for urban spaces. Be honest, specific and constructive; you score, you do not rewrite.',
    images: [imagePath(proposal_id)],
    prompt: `Project brief and city requirements:\n"""${project_brief}"""\nChallenges the citizen rated:\n${ratingsText(challenge_ratings)}\n\nThe image is the citizen's visual proposal. Rate it on each dimension ${JSON.stringify(FEEDBACK_DIMENSIONS)} with a level in ${JSON.stringify(FEEDBACK_LEVELS)} and a one-sentence reason a citizen understands.\n- city_requirements: fit with the brief's requirements\n- feasibility: technical / practical feasibility\n- cost: good = low cost, poor = expensive\n- climate_impact: good = positive for climate adaptation & biodiversity\nReturn {"feedback_indicators":[{"dimension":"city_requirements","level":"good","reason":"..."}]}`,
  });
  return validateFeedback(out);
}

/** P1/P2 [model generate]~: brief + ratings + proposal_n + feedback_indicators_n → improvement_suggestions_n* */
export async function suggestImprovements({ project_brief, challenge_ratings, proposal_id, feedback_indicators }) {
  const fb = feedback_indicators.map((f) => `- ${f.dimension}: ${f.level} — ${f.reason}`).join('\n');
  const out = await callModel({
    system: 'You are a friendly co-design assistant who helps citizens improve their visual proposals for urban spaces.',
    images: [imagePath(proposal_id)],
    prompt: `Project brief:\n"""${project_brief}"""\nChallenges the citizen rated:\n${ratingsText(challenge_ratings)}\nAssessment of the current proposal (image):\n${fb}\n\nWrite 2 to 4 short, concrete suggestions (max 20 words each) that the citizen could ask for as the next visual edit, prioritising the weakest dimensions. Phrase each as an edit instruction, e.g. "Replace the paving under the benches with grass pavers".\nReturn {"improvement_suggestions":["..."]}`,
  });
  return validateSuggestions(out);
}

/** P4 [model assign]: submission_1 + community_ideas_1* → need_categories_1* */
export async function assignNeeds(ideas) {
  const ids = ideas.map((i) => i.id);
  const out = await callModel({
    system: 'You cluster citizen proposals for a participation platform by the common need they address.',
    prompt: `Assign each proposal exactly one need category from ${JSON.stringify(NEED_CATEGORIES)}.\nProposals:\n${ideas.map((i) => `- id=${i.id}: "${i.title}" — ${i.description}${i.caption ? ` (image shows: ${i.caption})` : ''}`).join('\n')}\nReturn {"assignments":[{"id":"...","need":"seating"}]}`,
  });
  return validateAssignments(out, ids);
}
