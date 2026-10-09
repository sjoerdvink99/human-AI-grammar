import { spawn } from 'node:child_process';

/**
 * The single model-provider boundary. Every model step (model_1, model_2, model_3) calls this.
 * Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`),
 * started with CLAUDECODE removed from the environment. Swap the body to change provider.
 */
export interface ModelCall {
  role: 'model_1' | 'model_2' | 'model_3';
  system: string;
  prompt: string;
  /** Absolute paths of images the model must look at (read with the Read tool). */
  images?: string[];
  timeoutMs?: number;
}

const MODEL = process.env.MODEL ?? 'haiku';

export async function callModel(call: ModelCall): Promise<unknown> {
  const imageText = call.images?.length
    ? `\n\nFirst use the Read tool to view these image files:\n${call.images.map((p) => `- ${p}`).join('\n')}\n`
    : '';
  const prompt = `${call.prompt}${imageText}\n\nRespond with a single JSON object only, no prose, no code fences.`;
  const args = [
    '-p', prompt,
    '--output-format', 'json',
    '--model', MODEL,
    '--append-system-prompt', call.system,
    '--allowedTools', 'Read',
    '--max-turns', '4',
  ];
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn('claude', args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`${call.role} timed out`));
    }, call.timeoutMs ?? 120_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
  });
  let envelope: { result?: string; is_error?: boolean };
  try {
    envelope = JSON.parse(stdout);
  } catch {
    throw new Error(`${call.role}: could not parse CLI output`);
  }
  if (envelope.is_error || typeof envelope.result !== 'string') {
    throw new Error(`${call.role}: model error: ${String(envelope.result).slice(0, 300)}`);
  }
  return extractJson(envelope.result);
}

/** Pull the first JSON object out of a model reply. */
export function extractJson(text: string): unknown {
  const cleaned = text.replace(/```(?:json)?/g, '');
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('model reply contained no JSON object');
  return JSON.parse(cleaned.slice(start, end + 1));
}
