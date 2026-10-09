// The single provider boundary. Every model step calls callModel(); swap this function to change provider.
import { spawn } from 'node:child_process';

export interface ModelCall {
  role: 'model_1' | 'model_2' | 'model_3';
  system: string;
  prompt: string;
  schema: object; // JSON schema for structured output
  imagePaths?: string[]; // files the model may view
}

const MODEL_BY_ROLE: Record<ModelCall['role'], string | undefined> = {
  model_1: process.env.MODEL_1 ?? process.env.CLAUDE_MODEL,
  model_2: process.env.MODEL_2 ?? process.env.CLAUDE_MODEL,
  model_3: process.env.MODEL_3 ?? process.env.CLAUDE_MODEL,
};

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS ?? 180000);

export async function callModel<T>(call: ModelCall): Promise<T> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const images = call.imagePaths ?? [];
  const prompt = images.length
    ? `${call.prompt}\n\nFirst use the Read tool to view these image file(s), then answer:\n${images.map((p) => `- ${p}`).join('\n')}`
    : call.prompt;
  const args = [
    '-p', prompt,
    '--output-format', 'json',
    '--json-schema', JSON.stringify(call.schema),
    '--system-prompt', call.system,
    '--no-session-persistence',
    '--tools', images.length ? 'Read' : '',
  ];
  if (images.length) {
    args.push('--allowedTools', 'Read');
    for (const d of new Set(images.map((p) => p.replace(/\/[^/]+$/, '')))) args.push('--add-dir', d);
  }
  const model = MODEL_BY_ROLE[call.role];
  if (model) args.push('--model', model);

  const out = await new Promise<string>((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error(`${call.role} timed out`)); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !stdout) reject(new Error(`${call.role} failed (exit ${code}): ${stderr.slice(0, 500)}`));
      else resolve(stdout);
    });
  });

  let parsed: any;
  try { parsed = JSON.parse(out); } catch { throw new Error(`${call.role}: CLI returned non-JSON output`); }
  if (parsed.is_error) throw new Error(`${call.role}: ${parsed.result ?? 'model error'}`);
  if (parsed.structured_output) return parsed.structured_output as T;
  // fallback: extract JSON from the text result
  const text: string = parsed.result ?? '';
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error(`${call.role}: no structured output`);
  return JSON.parse(m[0]) as T;
}
