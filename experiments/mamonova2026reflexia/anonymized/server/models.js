// Model steps. One prompt per operation, built from the representations of the preceding state.
import { callModel, parseJsonReply } from './llm.js';

const MAX_SVG = 60000;

// ---------- model_1: writer / tutor ----------

/** model_1 generate~: r5 (story spec record) -> r6 (story text) */
export async function generateStory(r5) {
  const system = 'You are model_1, a children\'s author who writes short, accurate, age-appropriate stories that weave real facts into a narrative. You always reply with a single JSON object and nothing else.';
  const prompt = `Write an original short story for this reader, using the facts provided. Every fact you use must be stated accurately. Do not invent statistics.

STORY SPECIFICATION (r5):
${JSON.stringify(r5, null, 2)}

Requirements:
- About ${r5.targetWords} words in ${r5.paragraphs} paragraphs, vocabulary suited to a ${r5.reader.readingLevel} reader aged ${r5.reader.age}.
- The reader (${r5.reader.name}) may appear as a character, but the story needs a clear main character, a goal, and a beginning, middle and end.
- Weave in at least ${Math.min(2, Math.max(1, r5.facts.length))} of the facts naturally.${r5.reader.goal ? `\n- Support this learning goal: ${r5.reader.goal}` : ''}
- Nothing frightening, violent or unsuitable for children.

Reply as JSON: {"title": string, "paragraphs": [string, ...]}`;
  const out = parseJsonReply(await callModel({ role: 'model_1', system, prompt }));
  if (typeof out.title !== 'string' || !Array.isArray(out.paragraphs) || out.paragraphs.length < 2
      || !out.paragraphs.every((p) => typeof p === 'string' && p.trim())) {
    throw new Error('Story output failed validation (need title and at least two paragraphs)');
  }
  return `${out.title.trim()}\n\n${out.paragraphs.map((p) => p.trim()).join('\n\n')}`;
}

/** model_1 expand~: r6 (story) -> r7 (illustration prompt) */
export async function expandIllustrationPrompt(r6) {
  const system = 'You are model_1, an art director. You turn stories into one precise illustration brief. Reply with the brief only, no preamble.';
  const prompt = `Read this story and write an illustration brief for a single picture of its most important scene.
Describe: the scene, the characters and what they are doing, the setting, 3-5 key objects, the colour palette and mood.
Keep it under 120 words. Only include things that are in the story.

STORY (r6):
${r6}`;
  const r7 = (await callModel({ role: 'model_1', system, prompt })).trim();
  if (r7.length < 20) throw new Error('Illustration brief was empty');
  return r7.slice(0, 1500);
}

/** model_1 generate~: r6 + r8 + r10 + r11_2 -> r12 (feedback that instructs the learner) */
export async function generateFeedback({ r6, r8, r10, r11 }) {
  const system = 'You are model_1, a warm reading tutor. You give short, specific feedback that tells the learner exactly one or two things to do to improve their answer. You never just give away the full answer.';
  const prompt = `STORY (r6):
${r6}

PICTURE (r8, SVG source — read it to know what the picture shows):
${svgForContext(r8)}

QUESTION (r10): ${r10.text}
LEARNER'S ANSWER (r11): ${r11}

Write 2-4 sentences addressed directly to the learner: first say what is good about the answer, then give a concrete instruction for improving it (for example, point to the part of the story to re-read, or ask them to add a detail or a reason). If the answer is already complete and correct, say so and suggest one small way to make it even richer. Plain text only.`;
  const r12 = (await callModel({ role: 'model_1', system, prompt })).trim();
  if (!r12) throw new Error('Feedback was empty');
  return r12.slice(0, 1200);
}

/** model_1 generate~: r6 + r8 + rounds of (r10, r11_*, r12) -> r13 (reading report) */
export async function generateReport({ r6, r8, rounds, reader }) {
  const system = 'You are model_1, a reading tutor writing a short, encouraging progress report for a learner and their parent or teacher.';
  const transcript = rounds.map((r, i) => `Q${i + 1} (${r.r10.kind}): ${r.r10.text}
  First answer: ${r.first || '(none)'}
  Feedback: ${r.feedback || '(none)'}
  Revised answer: ${r.revised || '(not revised)'}`).join('\n\n');
  const prompt = `Reader: ${reader?.name || 'the learner'}${reader?.age ? `, age ${reader.age}` : ''}.

STORY (r6):
${r6}

PICTURE (r8, SVG source):
${svgForContext(r8)}

COMPREHENSION ROUNDS:
${transcript || '(no questions answered)'}

Write a reading report in plain text with these headings on their own lines:
Summary
Strengths
Things to practise
Next reading idea
Keep it under 220 words. Base every statement on the answers above; mention how answers changed after feedback.`;
  const r13 = (await callModel({ role: 'model_1', system, prompt })).trim();
  if (!r13) throw new Error('Report was empty');
  return r13;
}

/** model_1 generate~: r13 (report) + r14 (follow-up question) -> r15 (answer) */
export async function answerFollowUp({ r13, r14 }) {
  const system = 'You are model_1, a reading tutor answering questions about a reading report you wrote. Be concise and practical.';
  const prompt = `READING REPORT (r13):
${r13}

QUESTION (r14): ${r14}

Answer in at most 150 words, using only what the report supports. If the report does not contain the information, say so and suggest what to try.`;
  const r15 = (await callModel({ role: 'model_1', system, prompt })).trim();
  if (!r15) throw new Error('Answer was empty');
  return r15;
}

function svgForContext(svg) {
  if (!svg) return '(not available)';
  return svg.length > 12000 ? `${svg.slice(0, 12000)}…(truncated)` : svg;
}

// ---------- model_2: illustrator (SVG, since no image model is available) ----------

const ILLUSTRATOR_SYSTEM = 'You are model_2, an illustrator who draws children\'s-book illustrations as standalone SVG. Reply with exactly one <svg> element and nothing else. Use viewBox="0 0 800 560", flat colours, gradients and simple shapes; no text labels, no <script>, no external images or fonts.';

/** model_2 generate~: r7 (illustration brief) -> r8_1 (SVG) */
export async function generateIllustration(r7) {
  const prompt = `Draw this illustration:\n\n${r7}`;
  return sanitizeSvg(await callModel({ role: 'model_2', system: ILLUSTRATOR_SYSTEM, prompt }));
}

/** model_2 modify~: r8_n (SVG) + r9 (edit request) -> r8_{n+1} (SVG) */
export async function modifyIllustration({ r8, r9 }) {
  const prompt = `Here is the current illustration (r8):

${r8}

Change it as follows (r9): ${r9}

Keep everything else the same. Return the complete updated SVG.`;
  return sanitizeSvg(await callModel({ role: 'model_2', system: ILLUSTRATOR_SYSTEM, prompt }));
}

/** Validate generated SVG and strip anything active. */
export function sanitizeSvg(text) {
  const m = String(text).match(/<svg[\s\S]*<\/svg>/i);
  if (!m) throw new Error('Illustration output contained no <svg> element');
  let svg = m[0]
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/(href\s*=\s*)("|')(?!#)[^"']*\2/gi, '$1$2#$2');
  if (!/xmlns=/.test(svg)) svg = svg.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  if (svg.length > MAX_SVG) throw new Error('Illustration too large');
  return svg;
}
