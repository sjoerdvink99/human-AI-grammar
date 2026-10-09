// The single model-provider function. Every model step ([model_1 extract], [model_2 evaluate],
// [model_3 evaluate]) goes through callModel(). To swap provider, reimplement this function.
//
// Current provider: the locally installed Claude Code CLI, run as
//   claude -p <prompt> --output-format json --json-schema <schema> --tools Read ...
// with the CLAUDECODE environment variable removed. Images are passed as file paths that the
// CLI reads with its Read tool (stream-json input would require stream-json output).
import { spawn } from 'node:child_process';
import path from 'node:path';

export interface ModelRequest {
  /** Role/configuration of the model (one per design actor). */
  system: string;
  /** Task prompt, built only from representations in the preceding state. */
  prompt: string;
  /** Absolute paths of images the model must look at. */
  imagePaths?: string[];
  /** JSON schema the output must satisfy. */
  schema: object;
  model?: string;
  timeoutMs?: number;
}

export async function callModel<T>(req: ModelRequest): Promise<T> {
  const model = req.model ?? process.env.MODEL ?? 'sonnet';
  const dirs = [...new Set((req.imagePaths ?? []).map((p) => path.dirname(p)))];
  const imageList = (req.imagePaths ?? []).map((p) => `- ${p}`).join('\n');
  const prompt =
    req.prompt +
    (imageList ? `\n\nImages (open every one with the Read tool before answering):\n${imageList}\n` : '') +
    '\nReturn only the structured result.';
  const args = [
    '-p',
    prompt,
    '--output-format',
    'json',
    '--json-schema',
    JSON.stringify(req.schema),
    '--system-prompt',
    req.system,
    '--model',
    model,
    '--tools',
    'Read',
    '--allowedTools',
    'Read',
    ...dirs.flatMap((d) => ['--add-dir', d]),
  ];
  const env = { ...process.env };
  delete env.CLAUDECODE;

  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, { env, cwd: dirs[0] ?? process.cwd(), stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('model call timed out'));
    }, req.timeoutMs ?? 8 * 60_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited with ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
  });

  let envelope: { is_error?: boolean; result?: string; structured_output?: unknown; subtype?: string };
  try {
    envelope = JSON.parse(stdout);
  } catch {
    throw new Error(`could not parse CLI output: ${stdout.slice(0, 300)}`);
  }
  if (envelope.is_error) throw new Error(`model error (${envelope.subtype}): ${String(envelope.result).slice(0, 300)}`);
  if (envelope.structured_output !== undefined) return envelope.structured_output as T;
  // Fallback: extract JSON from the text result.
  const text = envelope.result ?? '';
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error(`model returned no JSON: ${text.slice(0, 300)}`);
  return JSON.parse(m[0]) as T;
}
