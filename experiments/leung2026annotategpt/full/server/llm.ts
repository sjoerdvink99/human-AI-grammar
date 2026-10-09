// The single provider boundary. Every model step in the design calls `callModel`.
// Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`).
// To swap providers, reimplement this function; callers only depend on its signature.
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

export interface ModelRequest {
  /** Which model role in the design this call implements (for logging / config). */
  role: 'model_1' | 'model_2';
  model: string;
  system: string;
  prompt: string;
  /** JSON Schema the output must satisfy. */
  schema: object;
  /** Optional images (PNG data URLs or base64) that the model must look at. */
  images?: { name: string; dataUrl: string }[];
  timeoutMs?: number;
}

export async function callModel<T>(req: ModelRequest): Promise<T> {
  let dir: string | null = null;
  let prompt = req.prompt;
  const args = [
    '-p',
    '--output-format', 'json',
    '--model', req.model,
    '--no-session-persistence',
    '--system-prompt', req.system,
    '--json-schema', JSON.stringify(req.schema),
  ];

  if (req.images?.length) {
    // The CLI has no inline image input in -p mode: write images to a private temp dir
    // and give the model read-only access to exactly that directory.
    dir = await mkdtemp(path.join(tmpdir(), 'systemx-'));
    const paths: string[] = [];
    for (const img of req.images) {
      const b64 = img.dataUrl.replace(/^data:image\/\w+;base64,/, '');
      const p = path.join(dir, `${img.name}.png`);
      await writeFile(p, Buffer.from(b64, 'base64'));
      paths.push(p);
    }
    args.push('--tools', 'Read', '--allowedTools', 'Read', '--add-dir', dir);
    prompt +=
      '\n\nImages (open each with the Read tool before answering):\n' +
      req.images.map((img, i) => `- ${img.name}: ${paths[i]}`).join('\n');
  } else {
    args.push('--tools', '');
  }

  const env = { ...process.env };
  delete env.CLAUDECODE;

  try {
    const stdout = await new Promise<string>((resolve, reject) => {
      const child = spawn('claude', args, { env, cwd: dir ?? tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
      let out = '';
      let err = '';
      const timer = setTimeout(() => {
        child.kill('SIGTERM');
        reject(new Error(`${req.role} timed out`));
      }, req.timeoutMs ?? 180_000);
      child.stdout.on('data', (d) => (out += d));
      child.stderr.on('data', (d) => (err += d));
      child.on('error', (e) => { clearTimeout(timer); reject(e); });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code !== 0 && !out) reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
        else resolve(out);
      });
      // Prompt goes over stdin so long documents do not hit argv limits.
      child.stdin.end(prompt);
    });

    const envelope = JSON.parse(stdout);
    if (envelope.is_error) throw new Error(`${req.role} error: ${envelope.result ?? envelope.subtype}`);
    if (envelope.structured_output) return envelope.structured_output as T;
    return parseJsonLoose(envelope.result) as T;
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true });
  }
}

function parseJsonLoose(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[{[]/);
  return JSON.parse(start >= 0 ? body.slice(start) : body);
}
