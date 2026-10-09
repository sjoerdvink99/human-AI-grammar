// Model operations. model_1 = large language model, model_2 = text-to-image model.
// One prompt per operation, built only from the representations in the preceding state.
import { callModel, parseJsonOutput } from './llm.js';

// ---------- model_1 (LLM) ----------
const MODEL_1_SYSTEM = 'You are a warm, non-judgemental reflection companion inside a mobile app that helps people reflect on their YouTube viewing. Never moralise or shame. Write in second person ("you"). Output only what is asked, with no preamble.';

/** [model_1 generate]~  weekly_metadata_1 -> summary_1 */
export async function generateSummary(weeklyMetadata) {
  const compact = {
    totalVideos: weeklyMetadata.totalVideos,
    weeks: weeklyMetadata.weeks.map(w => ({
      weekStart: w.weekStart, count: w.count, topCategories: w.topCategories, topChannels: w.topChannels,
      sampleTitles: w.videos.slice(0, 40).map(v => v.title),
    })),
  };
  const text = await callModel({
    system: MODEL_1_SYSTEM,
    prompt: `Here is a person's YouTube watch history metadata, grouped by week (JSON):\n${JSON.stringify(compact)}\n\n` +
      'Write a reflective summary of their viewing (120-200 words, plain prose, 2-3 short paragraphs). ' +
      'Cover: (1) the dominant themes and topics, (2) the emotional tones the content likely carried (e.g. calming, energising, anxious, nostalgic), ' +
      '(3) any notable change from week to week. Do not list raw numbers excessively; do not give advice.',
  });
  return validateText(text, 'summary');
}

/** [model_1 expand]~  summary_1 -> image_prompt_1 */
export async function expandImagePrompt(summary) {
  const text = await callModel({
    system: 'You convert reflective text into an image prompt for a text-to-image model. Output a single paragraph image prompt only.',
    prompt: `Reflective summary of someone's video viewing:\n"""${summary}"""\n\n` +
      'Write one descriptive image prompt (60-110 words) for a symbolic, metaphorical illustration of this viewing period. ' +
      'Represent the dominant themes as concrete visual elements and the emotional tones through colour, light and composition. ' +
      'No text, logos, brand names, or real people in the image.',
  });
  return validateText(text, 'image prompt');
}

/** [model_1 generate]~  summary + image + stage_guide + reflection_log_2 -> followup_1 */
export async function generateFollowup({ summary, imageDescription, stageGuide, reflectionLog }) {
  const text = await callModel({
    system: MODEL_1_SYSTEM + ' You ask exactly one focused follow-up question.',
    prompt: `Viewing summary:\n"""${summary}"""\n\nReflective image shown to the user (description): ${imageDescription}\n\n` +
      `The user is in the "${stageGuide.title}" stage of Gibbs' Reflective Cycle (stage ${stageGuide.index + 1} of ${stageGuide.total}). Stage prompt: "${stageGuide.prompt}"\n\n` +
      `Reflection so far:\n${formatLog(reflectionLog)}\n\n` +
      `Ask ONE focused follow-up question (max 30 words) that helps the user go deeper on the "${stageGuide.title}" stage, grounded in what they just wrote. Output only the question.`,
  });
  return validateText(text, 'follow-up', 400);
}

/** [model_1 generate]~  summary + image + stage_guide + reflection_log -> session_summary_1 */
export async function summarizeSession({ summary, imageDescription, reflectionLog }) {
  const text = await callModel({
    system: MODEL_1_SYSTEM,
    prompt: `Viewing summary:\n"""${summary}"""\n\nReflective image (description): ${imageDescription}\n\n` +
      `Full guided reflection (Gibbs' Reflective Cycle):\n${formatLog(reflectionLog)}\n\n` +
      'Summarise the key points of this session as a short markdown bullet list grouped under the headings ' +
      '"What happened", "Feelings", "Insights", and "Action plan". Use the user\'s own words where possible. Max 180 words.',
  });
  return validateText(text, 'session summary');
}

/** [model_1 generate]~  session_summary_1 + chat_message_1 -> chat_reply_1 */
export async function chatReply({ sessionSummary, chatMessage, history = [] }) {
  const prior = history.slice(-10).map(t => `${t.role === 'user' ? 'User' : 'You'}: ${t.text}`).join('\n');
  const text = await callModel({
    system: MODEL_1_SYSTEM + ' You are now in an open-ended conversation; keep replies concise (under 120 words) and conversational.',
    prompt: `Key points of the user's guided reflection session:\n"""${sessionSummary}"""\n\n` +
      (prior ? `Conversation so far:\n${prior}\n\n` : '') +
      `User: ${chatMessage}\n\nReply to the user.`,
  });
  return validateText(text, 'chat reply');
}

function formatLog(log) {
  return log.map(e => `[${e.stage}] ${e.kind === 'followup' ? 'Follow-up question' : 'User'}: ${e.text}`).join('\n') || '(nothing yet)';
}

function validateText(text, what, max = 4000) {
  const t = (text || '').trim();
  if (!t) throw new Error(`Model returned an empty ${what}`);
  return t.length > max ? t.slice(0, max) : t;
}

// ---------- model_2 (text-to-image) ----------
// No image-generation API is available in this environment, so model_2 is a separate model role
// that renders an SVG illustration. Replace generateImage/modifyImage to use a real text-to-image model.
const MODEL_2_SYSTEM = 'You are an illustration renderer acting as a text-to-image model. You output a single self-contained SVG document only — no prose, no markdown. ' +
  'Canvas: viewBox="0 0 512 512". Use rich shapes, gradients and layered composition to make an evocative, painterly illustration. No <script>, no external references, no <text> elements. Keep it under 9000 characters.';

/** [model_2 generate]~  image_prompt_1 -> image_1 */
export async function generateImage(imagePrompt) {
  const out = await callModel({ system: MODEL_2_SYSTEM, prompt: `Image prompt:\n${imagePrompt}\n\nReturn a JSON object {"svg": "<svg ...>...</svg>", "description": "one sentence describing what the image shows"}.` });
  return toImage(out);
}

/** [model_2 modify]~  image_1 + correction_1 -> image_2 */
export async function modifyImage(image, correction) {
  const out = await callModel({
    system: MODEL_2_SYSTEM,
    prompt: `Current image (SVG):\n${image.svg}\n\nCurrent image description: ${image.description}\n\n` +
      `The user says the image has these problems (missing, distracting, or inaccurate elements):\n"""${correction}"""\n\n` +
      'Produce a corrected image that fixes these problems while keeping what was not criticised. ' +
      'Return a JSON object {"svg": "<svg ...>...</svg>", "description": "one sentence describing what the corrected image shows"}.',
  });
  return toImage(out);
}

function toImage(out) {
  let svg, description = '';
  try { const j = parseJsonOutput(out); svg = j.svg; description = j.description || ''; } catch { svg = out; }
  return { svg: sanitizeSvg(svg), description: String(description).slice(0, 500) };
}

/** Validate model_2 output: must be one SVG document; strip active content. */
export function sanitizeSvg(raw) {
  const m = String(raw || '').match(/<svg[\s\S]*<\/svg>/i);
  if (!m) throw new Error('Image model did not return an SVG image');
  let svg = m[0]
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/(href\s*=\s*["'])(?!#)[^"']*(["'])/gi, '$1#$2');
  if (!/xmlns=/.test(svg)) svg = svg.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  return svg;
}
