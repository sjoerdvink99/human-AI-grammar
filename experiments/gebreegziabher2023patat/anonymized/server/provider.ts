import { spawn } from 'node:child_process';

export interface ModelRequest {
  /** which design step is calling, for logs */
  step: string;
  system: string;
  prompt: string;
  /** JSON Schema the output must satisfy */
  schema: object;
}

const MODEL = process.env.CLAUDE_MODEL ?? 'sonnet';
const TIMEOUT_MS = Number(process.env.CLAUDE_TIMEOUT_MS ?? 240_000);

/**
 * The single model provider used by every LLM step (model_2 translate, model_3 assign).
 * Swap this function to use another provider; callers only depend on the signature.
 * Implementation: the local Claude Code CLI in print mode with structured JSON output,
 * started without the CLAUDECODE environment variable and with all tools disabled.
 */
export async function callModel<T>(req: ModelRequest): Promise<T> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    '-p',
    '--output-format', 'json',
    '--model', MODEL,
    '--tools', '',
    '--system-prompt', req.system,
    '--json-schema', JSON.stringify(req.schema),
  ];
  const started = Date.now();
  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn('claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error(`model call timed out after ${TIMEOUT_MS} ms`)); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited with ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(req.prompt);
  });
  let envelope: { is_error?: boolean; result?: string; structured_output?: unknown; total_cost_usd?: number };
  try {
    envelope = JSON.parse(stdout);
  } catch {
    throw new Error(`could not parse CLI output: ${stdout.slice(0, 300)}`);
  }
  if (envelope.is_error) throw new Error(`model error: ${String(envelope.result).slice(0, 300)}`);
  console.log(`[model] ${req.step} ${(Date.now() - started) / 1000}s $${envelope.total_cost_usd?.toFixed(4) ?? '?'}`);
  if (envelope.structured_output !== undefined) return envelope.structured_output as T;
  // Fallback: pull the first JSON object out of the text result.
  const text = envelope.result ?? '';
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error(`model returned no JSON: ${text.slice(0, 300)}`);
  return JSON.parse(m[0]) as T;
}
