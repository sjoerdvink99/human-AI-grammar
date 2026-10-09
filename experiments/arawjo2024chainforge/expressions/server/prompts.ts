// Prompt construction for each model operation. One prompt per operation.

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

/** model_1 generate: a plain prompt, or a follow-up turn on top of an extracted chat history (process 12). */
export function generationPrompt(prompt: string, history?: ChatMessage[]): string {
  if (!history || history.length === 0) return prompt;
  const transcript = history
    .map((m) => `<${m.role}>\n${m.content}\n</${m.role}>`)
    .join('\n');
  return (
    `The following is the conversation so far between the user and you (the assistant):\n\n${transcript}\n\n` +
    `Continue the conversation. Reply as the assistant to the user's next message:\n\n${prompt}`
  );
}

export const GENERATION_SYSTEM =
  'You are a helpful assistant. Answer the user message directly, without preamble about being an AI unless asked.';

/** model_2 evaluate (process 7): score one response against a rubric on a numeric scale. */
export const SCORER_SYSTEM =
  'You are a strict evaluator of AI-generated responses. You follow the scoring rubric exactly and reply only with a JSON object.';

export function scoringPrompt(rubric: string, response: string, context: string, min: number, max: number) {
  return (
    `Scoring rubric:\n${rubric}\n\n` +
    (context ? `The prompt that produced the response:\n<prompt>\n${context}\n</prompt>\n\n` : '') +
    `Response to score:\n<response>\n${response}\n</response>\n\n` +
    `Give a score that is a number from ${min} to ${max}. ` +
    `Reply with only this JSON and nothing else: {"score": <number>, "reason": "<one short sentence>"}`
  );
}

/** model_2 extract (process 8): pull one number out of a response. */
export const EXTRACTOR_SYSTEM =
  'You extract a single numeric value from text. You reply only with a JSON object.';

export function extractionPrompt(instruction: string, response: string) {
  return (
    `What to extract:\n${instruction}\n\n` +
    `Text:\n<text>\n${response}\n</text>\n\n` +
    `Reply with only this JSON and nothing else: {"value": <number or null if not present>}`
  );
}

/** Validate generative scorer output: parse the JSON and check the number is in range. */
export function parseNumberJson(raw: string, key: string, min?: number, max?: number): number | null {
  const match = raw.match(/\{[\s\S]*\}/);
  let v: unknown = null;
  if (match) {
    try {
      v = JSON.parse(match[0])[key];
    } catch {
      /* fall through */
    }
  }
  if (v === null || v === undefined) {
    const num = raw.match(/-?\d+(\.\d+)?/);
    v = num ? Number(num[0]) : null;
  }
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  if (!Number.isFinite(n)) return null;
  if (min !== undefined && n < min) return null;
  if (max !== undefined && n > max) return null;
  return n;
}
