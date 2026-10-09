// Model operations. One prompt per operation, built only from the representations
// in the state preceding that operation in the design.

import { callModel } from './model.js';

const MODEL_1_SYSTEM =
  'You help a person reflect on their own YouTube viewing. You are warm, curious and non-judgemental. ' +
  'You never moralise about screen time. Write plain prose without markdown headings.';

const MODEL_2_SYSTEM =
  'You are an illustrator that draws with SVG. You output exactly one standalone SVG document and nothing else: ' +
  'no prose, no markdown fences. Use viewBox="0 0 800 600", width="800" height="600", xmlns="http://www.w3.org/2000/svg". ' +
  'Use only shapes, paths, gradients, filters and <text>. No <script>, no <foreignObject>, no external references, no event attributes. ' +
  'Prefer a rich, illustrative, symbolic scene over a chart.';

// ---------- validation of generative outputs ----------

export function cleanText(text, { maxLen = 6000 } = {}) {
  const t = String(text || '').trim();
  if (!t) throw new Error('model returned empty text');
  return t.length > maxLen ? t.slice(0, maxLen) : t;
}

/** Extract and sanitise one SVG document from model output. Throws if none is present. */
export function sanitizeSvg(text) {
  const m = String(text || '').match(/<svg[\s\S]*<\/svg>/i);
  if (!m) throw new Error('model did not return an SVG image');
  let svg = m[0];
  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/(href\s*=\s*)("|')\s*(?!#)[^"']*\2/gi, '$1$2#$2');
  if (!/xmlns=/.test(svg.slice(0, 300))) svg = svg.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  if (svg.length > 200000) throw new Error('SVG too large');
  return svg;
}

function truncate(s, n) {
  return s.length > n ? `${s.slice(0, n)}\n…(truncated)` : s;
}

// ---------- process 1 ----------

/** [model_1 generate]~ weekly_metadata_1 -> summary_1 */
export async function generateSummary({ weeklyMetadata }) {
  const prompt =
    'Here is structured metadata about one week of my YouTube viewing (JSON):\n\n' +
    truncate(JSON.stringify(weeklyMetadata, null, 1), 30000) +
    '\n\nWrite a summary of my week of viewing in 2–3 short paragraphs (max 220 words), addressed to me as "you". ' +
    'Cover the main themes and interests, the channels I returned to, and when I tended to watch (days, time of day). ' +
    'Be descriptive and specific, not evaluative.';
  return cleanText(await callModel({ role: 'model_1', system: MODEL_1_SYSTEM, prompt }), { maxLen: 3000 });
}

/** [model_1 expand]~ summary_1 -> summary_1 + image_prompt_1 */
export async function expandImagePrompt({ summary }) {
  const prompt =
    'Here is a summary of a week of someone\'s YouTube viewing:\n\n' +
    summary +
    '\n\nExpand it into a prompt for an illustrator: describe one single image (a symbolic scene, not a chart) ' +
    'that captures the character of this week of viewing. Describe composition, key objects and what they stand for, ' +
    'colours and mood. 80–140 words. Output only the image prompt.';
  return cleanText(await callModel({ role: 'model_1', system: MODEL_1_SYSTEM, prompt }), { maxLen: 2000 });
}

/** [model_2 generate]~ image_prompt_1 -> image_1 */
export async function generateImage({ imagePrompt }) {
  const prompt = `Draw this image as SVG:\n\n${imagePrompt}`;
  return sanitizeSvg(await callModel({ role: 'model_2', system: MODEL_2_SYSTEM, prompt }));
}

// ---------- process 2 ----------

/** [model_2 modify]~ image_1 + correction_1 -> image_2 */
export async function modifyImage({ image, correction }) {
  const prompt =
    'Here is an existing SVG image:\n\n' +
    image +
    '\n\nRevise it according to this correction from the viewer, keeping everything else as it is:\n\n' +
    correction +
    '\n\nOutput the complete revised SVG only.';
  return sanitizeSvg(await callModel({ role: 'model_2', system: MODEL_2_SYSTEM, prompt }));
}

// ---------- process 3 ----------

function reflectionContext({ summary, image, stageGuide, reflectionLog }) {
  return (
    `SUMMARY OF THE WEEK:\n${summary}\n\n` +
    `IMAGE OF THE WEEK (SVG source):\n${truncate(image, 8000)}\n\n` +
    (stageGuide
      ? `CURRENT REFLECTION STAGE (${stageGuide.index + 1}/${stageGuide.total}): ${stageGuide.name}\nGoal: ${stageGuide.goal}\nGuiding question: ${stageGuide.question}\n\n`
      : '') +
    `REFLECTION LOG SO FAR:\n${reflectionLog}\n`
  );
}

/** [model_1 generate]~ summary_1 + image_1 + stage_guide_1 + reflection_log_2 -> followup_1 */
export async function generateFollowup({ summary, image, stageGuide, reflectionLog }) {
  const prompt =
    reflectionContext({ summary, image, stageGuide, reflectionLog }) +
    '\nThe person has just written their entry for the current stage (the last entry in the log). ' +
    'Ask exactly ONE short follow-up question (max 40 words) that helps them go deeper within the goal of this stage, ' +
    'grounded in what they wrote and, where relevant, in the summary or image. Output only the question.';
  let q = cleanText(await callModel({ role: 'model_1', system: MODEL_1_SYSTEM, prompt }), { maxLen: 600 });
  q = q.replace(/^["“]|["”]$/g, '').trim();
  return q;
}

/** [model_1 generate]~ summary_1 + image_1 + stage_guide_1 + reflection_log -> session_summary_1 */
export async function generateSessionSummary({ summary, image, stageGuide, reflectionLog }) {
  const prompt =
    reflectionContext({ summary, image, stageGuide, reflectionLog }) +
    '\nThe guided reflection is complete. Write a session summary for the person (addressed as "you", max 250 words): ' +
    'what their week of viewing looked like, how they felt about it, what they concluded, and the intentions they set for next week. ' +
    'Use their own words where possible. Do not add advice they did not arrive at themselves.';
  return cleanText(await callModel({ role: 'model_1', system: MODEL_1_SYSTEM, prompt }), { maxLen: 4000 });
}

// ---------- process 4 ----------

/** [model_1 generate]~ session_summary_1 + chat_message_1 -> chat_reply_1 */
export async function generateChatReply({ sessionSummary, chatMessage, history = [] }) {
  const transcript = history
    .slice(-12)
    .map((m) => `${m.role === 'user' ? 'PERSON' : 'YOU'}: ${m.text}`)
    .join('\n');
  const prompt =
    `SESSION SUMMARY OF THE PERSON'S REFLECTION:\n${sessionSummary}\n\n` +
    (transcript ? `CONVERSATION SO FAR:\n${transcript}\n\n` : '') +
    `PERSON: ${chatMessage}\n\n` +
    'Reply to the person (max 150 words), grounded in the session summary. Output only your reply.';
  return cleanText(await callModel({ role: 'model_1', system: MODEL_1_SYSTEM, prompt }), { maxLen: 3000 });
}
