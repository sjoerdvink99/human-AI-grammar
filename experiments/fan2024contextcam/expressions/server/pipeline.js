// Every [model_n op] of the design as one function: typed input → prompt → validated typed output.
// Prompts are built only from the representations in the state preceding each step.
import { callModel } from './provider.js';
import { parseJson, validateVector, validateStringList, sanitizeSvg, pickFields, EDITING_MODELS } from './tools.js';

const J = (o) => JSON.stringify(o, null, 2);

/** Call a model role, validate its output, retry once on validation failure. */
async function ask(role, system, prompt, { validate = (x) => x, mock, cwd, allowRead } = {}) {
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    const p = attempt ? `${prompt}\n\nYour previous answer was invalid (${lastErr.message}). Follow the output format exactly.` : prompt;
    const raw = await callModel(role, system, p, { mock, cwd, allowRead });
    try { return validate(raw); } catch (e) { lastErr = e; }
  }
  throw new Error(`${role}: invalid output after retry — ${lastErr.message}`);
}

// ───────────── model roles (separate system prompts = separate configurations) ─────────────
const SYS = {
  model_1: 'You are the Context Analyst of an AI painting companion. You weigh situational context (date, time, season, holidays, words in the request, photo statistics, user preferences) for how useful each item is as inspiration for a painting. You answer with JSON only.',
  model_2: 'You are the Theme Writer of an AI painting companion. You turn selected context into evocative, concrete painting themes and expand a chosen theme into a short idea. Be imaginative but grounded in the context given.',
  model_3: 'You are the Creative Director of an AI painting companion. You develop ideas into concrete visual concepts (subject, composition, palette, light, style), plan revisions, and give practical artistic advice.',
  model_4: 'You are the Prompt Engineer of an AI painting companion. You translate creative concepts into precise prompts for image generation and image editing models, and choose which editing model fits an edit.',
  model_5: 'You are the Preference Analyst of an AI painting companion. You read conversation logs and infer the user\'s stable artistic preferences. Answer with JSON only.',
  model_6: 'You are the Painter: an image generation model that paints by writing a single self-contained SVG document. Use rich layered shapes, gradients, filters (feTurbulence, feGaussianBlur, etc.) and texture to make a painterly picture. Never use <script>, <foreignObject>, external images, or fonts. Output only the SVG.',
  model_7: 'You are the Image Editor: an image editing model that edits pictures by writing SVG. Output only the SVG document. Never use <script>, <foreignObject> or external resources.',
  model_8: 'You are the Captioner: a vision model that describes images accurately and concisely.',
};

// ═════════════ Process 1 / 5 / 7: context → vectors → selection → themes ═════════════

/** [model_1 assign]: request (+photo_description) + context → standard_vector + vice_vector */
export async function model1Assign({ request, context, photo_description }) {
  const prompt = `Request: ${request}
${photo_description ? `Photo description: ${photo_description}\n` : ''}Context record:
${J(context)}

For EVERY field of the context record, assign two scores in [0,1]:
- standard: how directly relevant the field is to what the user asked for (the main, expected inspiration).
- vice: how valuable the field is as a secondary, alternate or surprising angle (the runner-up inspiration).
Fields that are empty or null get 0 for both.
Return JSON: {"standard_vector": {"<field>": number, ...}, "vice_vector": {"<field>": number, ...}}`;
  return ask('model_1', SYS.model_1, prompt, {
    validate: (raw) => {
      const o = parseJson(raw);
      return { standard_vector: validateVector(o.standard_vector, context), vice_vector: validateVector(o.vice_vector, context) };
    },
    mock: () => J({ standard_vector: Object.fromEntries(Object.keys(context).map((k, i) => [k, k === 'request_text' ? 1 : 0.9 - i * 0.08])), vice_vector: Object.fromEntries(Object.keys(context).map((k, i) => [k, 0.2 + i * 0.07])) }),
  });
}

/** [model_1 select]: context + vectors → selected_context (+ alternate_context unless withAlternate=false) */
export async function model1Select({ request, context, standard_vector, vice_vector, photo_description, withAlternate = true }) {
  const prompt = `Request: ${request}
${photo_description ? `Photo description: ${photo_description}\n` : ''}Context record:
${J(context)}
standard_vector: ${J(standard_vector)}
vice_vector: ${J(vice_vector)}

Select the context fields to use as inspiration.
- "selected": 2-4 fields forming the primary context (favour high standard scores; always include request_text if non-empty).
${withAlternate ? '- "alternate": 1-3 fields forming an alternate context (favour high vice scores; must differ from "selected").\n' : ''}Use only field names present in the context record.
Return JSON: {"selected": ["field", ...]${withAlternate ? ', "alternate": ["field", ...]' : ''}, "reason": "one sentence"}`;
  return ask('model_1', SYS.model_1, prompt, {
    validate: (raw) => {
      const o = parseJson(raw);
      const keys = Object.keys(context);
      const sel = (o.selected || []).filter((k) => keys.includes(k));
      if (!sel.length) throw new Error('selected must name at least one context field');
      const out = { selected_context: pickFields(context, sel), reason: String(o.reason || '') };
      if (withAlternate) {
        const alt = (o.alternate || []).filter((k) => keys.includes(k) && !sel.includes(k));
        out.alternate_context = pickFields(context, alt.length ? alt : keys.filter((k) => !sel.includes(k)).sort((a, b) => vice_vector[b] - vice_vector[a]).slice(0, 1));
      }
      return out;
    },
    mock: () => J({ selected: ['request_text', 'season', 'time_of_day'], alternate: ['holiday'], reason: 'mock' }),
  });
}

/** [model_1 select] in Process 7: preferences + future_request + future_context → future_selected_context */
export async function model1SelectWithPreferences({ preferences, future_request, future_context }) {
  const prompt = `User preferences (learned):
${J(preferences)}
Request: ${future_request}
Context record:
${J(future_context)}

Select the context that should inspire painting themes for this user. You may select context fields AND preference fields.
Return JSON: {"context_fields": ["field", ...], "preference_fields": ["field", ...], "reason": "one sentence"}`;
  return ask('model_1', SYS.model_1, prompt, {
    validate: (raw) => {
      const o = parseJson(raw);
      const c = (o.context_fields || []).filter((k) => k in future_context);
      const p = (o.preference_fields || []).filter((k) => preferences && k in preferences);
      if (!c.length && !p.length) throw new Error('nothing selected');
      return { future_selected_context: { ...pickFields(future_context, c), ...(p.length ? { preferences: pickFields(preferences, p) } : {}) }, reason: String(o.reason || '') };
    },
    mock: () => J({ context_fields: ['request_text', 'season'], preference_fields: ['styles'], reason: 'mock' }),
  });
}

/** [model_2 generate]~: selected context (+ alternate / photo_description) → themes* */
export async function model2GenerateThemes({ selected_context, alternate_context, photo_description, mode = 'paint' }) {
  const prompt = `${photo_description ? `The user uploaded a photo. Photo description: ${photo_description}\n` : ''}Primary context:
${J(selected_context)}
${alternate_context && Object.keys(alternate_context).length ? `Alternate context:\n${J(alternate_context)}\n` : ''}
${mode === 'photo'
    ? 'Suggest 5 distinct creative ways to transform or re-imagine this photo, inspired by the primary context.'
    : `Suggest 5 distinct painting themes. ${alternate_context && Object.keys(alternate_context).length ? 'Make 3 from the primary context and 2 that also draw on the alternate context.' : ''}`}
Each item: a short evocative title, a colon, then one sentence.
Return JSON only: {"items": ["Title: sentence", ...]}`;
  return ask('model_2', SYS.model_2, prompt, {
    validate: (raw) => validateStringList(parseJson(raw).items, 3, 6),
    mock: () => J({ items: ['Winter Lantern: a warm window glowing in snow', 'Quiet Harbor: boats at dusk', 'Frost Garden: icy flowers at dawn'] }),
  });
}

// ═════════════ Process 2: topic → idea → ideation → prompts → image → caption ═════════════

/** [model_2 expand]~: topic → topic_idea */
export async function model2ExpandTopic({ topic }) {
  return ask('model_2', SYS.model_2, `Chosen theme: ${topic}\n\nExpand this theme into a short idea (3-4 sentences): the story or feeling behind it and what the painting is about. Plain text only.`, {
    validate: nonEmpty, mock: () => `An idea about ${topic}.`,
  });
}

/** [model_3 expand]~: topic_idea → image_ideation */
export async function model3ExpandIdeation({ topic_idea }) {
  return ask('model_3', SYS.model_3, `Idea: ${topic_idea}\n\nDevelop this into a concrete visual concept for one painting. Use these labelled lines:\nSubject: ...\nComposition: ...\nPalette: ...\nLight: ...\nStyle: ...\nMood: ...\nPlain text only.`, {
    validate: nonEmpty, mock: () => 'Subject: a lantern\nComposition: centered\nPalette: amber, navy\nLight: warm glow\nStyle: impressionist\nMood: calm',
  });
}

/** [model_4 translate]~: image_ideation + paint_request → positive_prompt + negative_prompt */
export async function model4TranslatePrompts({ image_ideation, paint_request }) {
  const prompt = `Visual concept:\n${image_ideation}\n\nUser's painting request: ${paint_request || '(none)'}\n\nWrite a positive prompt (what the image must show, comma-separated descriptors, include style, palette, composition, honour the user's request) and a negative prompt (what to avoid).\nReturn JSON only: {"positive_prompt": "...", "negative_prompt": "..."}`;
  return ask('model_4', SYS.model_4, prompt, {
    validate: (raw) => {
      const o = parseJson(raw);
      if (!o.positive_prompt || typeof o.positive_prompt !== 'string') throw new Error('positive_prompt missing');
      return { positive_prompt: o.positive_prompt.trim(), negative_prompt: String(o.negative_prompt || '').trim() };
    },
    mock: () => J({ positive_prompt: 'lantern, snow, impressionist', negative_prompt: 'text, watermark' }),
  });
}

/** [model_6 generate]~: positive_prompt + negative_prompt → image (SVG) */
export async function model6GenerateImage({ positive_prompt, negative_prompt }) {
  return ask('model_6', SYS.model_6, `Positive prompt: ${positive_prompt}\nNegative prompt (avoid): ${negative_prompt || '(none)'}\n\nPaint the picture as one SVG with viewBox="0 0 800 600". Output only the <svg>…</svg>.`, {
    validate: (raw) => sanitizeSvg(raw), mock: () => MOCK_SVG,
  });
}

/** [model_8 translate]~: image → image_caption */
export async function model8Caption({ svg }) {
  return ask('model_8', SYS.model_8, `Here is an image encoded as SVG source:\n${svg.slice(0, 60000)}\n\nWrite a one- or two-sentence caption describing what the picture shows and its mood, as a viewer would see it (do not mention SVG or code). Plain text only.`, {
    validate: nonEmpty, mock: () => 'A warm lantern glows against a snowy night.',
  });
}

// ═════════════ Process 3 / 5: edit loop ═════════════

/** [model_3 expand]~: image + edit_instruction → revision_idea */
export async function model3ExpandRevision({ svg, caption, edit_instruction }) {
  return ask('model_3', SYS.model_3, `Current painting${caption ? ` (caption: ${caption})` : ''}, SVG source:\n${svg.slice(0, 40000)}\n\nUser's edit instruction: ${edit_instruction}\n\nExpand the instruction into a concrete revision plan (2-4 sentences): what changes, where, and what must stay the same. Plain text only.`, {
    validate: nonEmpty, mock: () => `Revise: ${edit_instruction}`,
  });
}

const EDITOR_DOC = `Available editing models:
- local_edit: change a specific element or region, keep everything else identical.
- restyle: keep the composition, change global style, palette, light or texture.
- compose: add or remove objects while keeping the existing scene.
- repaint: repaint the whole picture from a new prompt, using the old one only as loose reference.`;

/** [model_4 select]: (image +) revision_idea → editing_model (categorical) */
export async function model4SelectEditor({ revision_idea }) {
  return ask('model_4', SYS.model_4, `Revision plan: ${revision_idea}\n\n${EDITOR_DOC}\n\nChoose the single best editing model. Return JSON only: {"editing_model": "<one of ${EDITING_MODELS.join('|')}>", "reason": "..."}`, {
    validate: (raw) => {
      const o = parseJson(raw);
      if (!EDITING_MODELS.includes(o.editing_model)) throw new Error(`editing_model must be one of ${EDITING_MODELS.join(', ')}`);
      return { editing_model: o.editing_model, reason: String(o.reason || '') };
    },
    mock: () => J({ editing_model: 'local_edit', reason: 'mock' }),
  });
}

/** [model_4 translate]~: revision_idea + editing_model → edit_prompt */
export async function model4TranslateEdit({ revision_idea, editing_model }) {
  return ask('model_4', SYS.model_4, `Revision plan: ${revision_idea}\nEditing model: ${editing_model}\n${EDITOR_DOC}\n\nWrite the edit prompt for that editing model: one precise imperative paragraph. Plain text only.`, {
    validate: nonEmpty, mock: () => `Edit: ${revision_idea}`,
  });
}

const EDITOR_CONFIG = {
  local_edit: 'Change ONLY the elements the prompt names. Copy every other element of the input SVG verbatim.',
  restyle: 'Keep every shape and the composition; change fills, gradients, filters and textures to the requested style.',
  compose: 'Keep the existing scene and add or remove the objects described, integrating them in perspective and light.',
  repaint: 'Repaint the full picture according to the prompt; you may restructure everything.',
};

/** [model_7 modify]~: image + editing_model + edit_prompt → image (next version) */
export async function model7Modify({ svg, editing_model, edit_prompt }) {
  return ask('model_7', `${SYS.model_7} Editing mode "${editing_model}": ${EDITOR_CONFIG[editing_model]}`,
    `Input image (SVG):\n${svg.slice(0, 80000)}\n\nEdit prompt: ${edit_prompt}\n\nOutput the full edited SVG with the same viewBox. Only the <svg>…</svg>.`, {
      validate: (raw) => sanitizeSvg(raw), mock: () => MOCK_SVG.replace('#f4c26b', '#e85d75'),
    });
}

// ═════════════ Process 4: advice ═════════════

/** [model_3 generate]~: image + image_caption + advice_request → suggestions* */
export async function model3Advice({ svg, caption, advice_request }) {
  return ask('model_3', SYS.model_3, `Painting caption: ${caption}\nPainting SVG source (for reference):\n${svg.slice(0, 30000)}\n\nUser asks: ${advice_request}\n\nGive 3-6 concrete, actionable suggestions. Return JSON only: {"items": ["...", ...]}`, {
    validate: (raw) => validateStringList(parseJson(raw).items, 1, 8), mock: () => J({ items: ['Add contrast', 'Warm the foreground'] }),
  });
}

// ═════════════ Process 5: photo ═════════════

/** [model_8 translate]~: photo → photo_description (vision via Read tool) */
export async function model8DescribePhoto({ photoFile, uploadDir }) {
  return ask('model_8', SYS.model_8, `Read the image file "./${photoFile}" and describe the photo in 2-4 sentences: subjects, setting, colours, light, mood. Plain text only, no preamble.`, {
    cwd: uploadDir, allowRead: true, validate: nonEmpty, mock: () => 'A photo of a cat on a windowsill in soft light.',
  });
}

/** [model_3 expand]~: photo + photo_topic → photo_ideation */
export async function model3ExpandPhotoIdeation({ photoFile, uploadDir, photo_topic }) {
  return ask('model_3', SYS.model_3, `Read the image file "./${photoFile}" (the user's photo).\nChosen transformation: ${photo_topic}\n\nDevelop a concrete plan for how this photo should be transformed. Labelled lines:\nKeep: ...\nChange: ...\nAdd: ...\nPalette/Light: ...\nStyle: ...\nPlain text only.`, {
    cwd: uploadDir, allowRead: true, validate: nonEmpty, mock: () => `Keep: subject\nChange: palette to ${photo_topic}`,
  });
}

/** [model_7 modify]~: photo + photo_editing_model + photo_edit_prompt → photo_edit (SVG composed over the photo) */
export async function model7ModifyPhoto({ photoFile, uploadDir, width, height, editing_model, edit_prompt }) {
  const w = width || 800, h = height || 600;
  const raw = await ask('model_7', `${SYS.model_7} Editing mode "${editing_model}": ${EDITOR_CONFIG[editing_model]}`,
    `Read the image file "./${photoFile}" to see the photo (${w}x${h}).
Edit prompt: ${edit_prompt}

You cannot change pixels directly. Produce an SVG with viewBox="0 0 ${w} ${h}" that includes the photo as <image href="PHOTO" x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="xMidYMid slice"/> and realises the edit with SVG filters on the photo (feColorMatrix, feComponentTransfer, feTurbulence+feDisplacementMap, blur, etc.) and painted overlay shapes/gradients positioned over the right regions of the photo. ${editing_model === 'repaint' ? 'You may cover the photo almost entirely with a repainting, keeping it faintly visible.' : ''}
The literal href must be "PHOTO". Output only the <svg>…</svg>.`, {
      cwd: uploadDir, allowRead: true,
      validate: (r) => { const s = sanitizeSvg(r, { allowHref: 'PHOTO' }); if (!/href\s*=\s*["']PHOTO["']/.test(s)) throw new Error('SVG must contain <image href="PHOTO">'); return s; },
      mock: () => `<svg viewBox="0 0 ${w} ${h}"><image href="PHOTO" width="${w}" height="${h}"/><rect width="${w}" height="${h}" fill="orange" opacity="0.2"/></svg>`,
    });
  return raw;
}

// ═════════════ Process 6: preferences ═════════════

const PREF_KEYS = ['favorite_subjects', 'styles', 'palettes', 'moods', 'dislikes'];

/** [model_5 extract]~: conversation_history → preferences (record) */
export async function model5ExtractPreferences({ conversation_history }) {
  return ask('model_5', SYS.model_5, `Conversation history:\n${conversation_history}\n\nInfer the user's artistic preferences from what they requested, which themes they chose, what they edited and what they asked about. Only include things supported by the history.\nReturn JSON only: {"favorite_subjects": [], "styles": [], "palettes": [], "moods": [], "dislikes": [], "notes": "one or two sentences"}`, {
    validate: (raw) => {
      const o = parseJson(raw);
      const out = {};
      for (const k of PREF_KEYS) out[k] = Array.isArray(o[k]) ? o[k].map(String).filter(Boolean).slice(0, 10) : [];
      out.notes = String(o.notes || '');
      return out;
    },
    mock: () => J({ favorite_subjects: ['lanterns'], styles: ['impressionist'], palettes: ['warm'], moods: ['calm'], dislikes: [], notes: 'mock' }),
  });
}

/** [model_3 expand]~ in Process 7: future_topic → future_ideation */
export async function model3ExpandFutureIdeation({ preferences, future_topic }) {
  return ask('model_3', SYS.model_3, `User preferences:\n${J(preferences)}\nChosen theme: ${future_topic}\n\nDevelop this into a concrete visual concept for one painting tailored to this user's preferences (respect their dislikes). Use these labelled lines:\nSubject: ...\nComposition: ...\nPalette: ...\nLight: ...\nStyle: ...\nMood: ...\nPlain text only.`, {
    validate: nonEmpty, mock: () => `Subject: ${future_topic}\nStyle: impressionist`,
  });
}

function nonEmpty(raw) {
  const s = String(raw).trim();
  if (!s) throw new Error('empty output');
  return s;
}

const MOCK_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600"><rect width="800" height="600" fill="#1d2a4a"/><circle cx="400" cy="300" r="80" fill="#f4c26b"/></svg>';
