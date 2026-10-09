// [model generate]~ : snapshot_2 + system_prompt_1 + question_1 -> answer_1
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { callModel } from './llm.js';
import { answerPrompt } from './prompts.js';

const DATA_URL = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export function validateAnswerRequest(body) {
  const errors = [];
  if (!body || typeof body !== 'object') return ['body must be a JSON object'];
  const { snapshot, systemPrompt, question } = body;
  if (typeof snapshot !== 'string' || !DATA_URL.test(snapshot)) errors.push('snapshot must be a base64 JPEG/PNG/WebP data URL');
  if (typeof systemPrompt !== 'string' || !systemPrompt.trim()) errors.push('systemPrompt must be non-empty text');
  if (typeof question !== 'string' || !question.trim()) errors.push('question must be non-empty text');
  if (typeof question === 'string' && question.length > 2000) errors.push('question is too long');
  return errors;
}

/** Make the answer fit for speech: strip markdown symbols, collapse whitespace. */
export function cleanAnswer(text) {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[*_#`>]+/g, '')
    .replace(/^\s*[-•]\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function generateAnswer({ snapshot, systemPrompt, question }) {
  const [, ext, b64] = snapshot.match(DATA_URL);
  const buf = Buffer.from(b64, 'base64');
  if (buf.length > MAX_IMAGE_BYTES) throw new Error('snapshot too large');

  const dir = await mkdtemp(join(tmpdir(), 'systemx-'));
  const imagePath = join(dir, `snapshot_2.${ext === 'jpeg' ? 'jpg' : ext}`);
  try {
    await writeFile(imagePath, buf);
    const raw = await callModel({
      system: systemPrompt,
      prompt: answerPrompt({ imagePath, question: question.trim() }),
      imagePaths: [imagePath],
    });
    const answer = cleanAnswer(raw);
    if (!answer) throw new Error('model returned an empty answer');
    return answer;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
