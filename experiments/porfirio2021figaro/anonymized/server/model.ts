// The single model step of the design: P2 [model assign] (r6 + r7 + r8) -> r9_1.
// All model access goes through callModel() so the provider can be swapped.
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { CATEGORIES, type Category, type ContentLabel, type Transcript, type Zone, type ZoneRoomLabel } from '../shared/types';

/**
 * Provider-agnostic model call: prompt in, text out.
 * Current provider: local Claude Code CLI (`claude -p --output-format json`), CLAUDECODE removed from env.
 */
export async function callModel(prompt: string, opts: { timeoutMs?: number } = {}): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const bin = process.env.CLAUDE_BIN || 'claude';
  return new Promise((resolve, reject) => {
    const child = spawn(bin, ['-p', '--output-format', 'json'], { env, cwd: tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error('Model call timed out')); }, opts.timeoutMs ?? 180_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(new Error(`Could not start model CLI: ${e.message}`)); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`Model CLI exited with ${code}: ${err.slice(0, 500) || out.slice(0, 500)}`));
      try {
        const envelope = JSON.parse(out);
        if (envelope.is_error) return reject(new Error(`Model error: ${envelope.result ?? 'unknown'}`));
        resolve(String(envelope.result ?? ''));
      } catch {
        reject(new Error(`Unexpected CLI output: ${out.slice(0, 300)}`));
      }
    });
    child.stdin.end(prompt);
  });
}

/** Pull the first JSON object out of a model reply (tolerates code fences and prose). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('No JSON object in model reply');
  return JSON.parse(body.slice(start, end + 1));
}

export interface ClassifyInput { zones: Zone[]; rooms: ZoneRoomLabel[]; transcripts: Transcript[] }

export function buildClassifyPrompt({ zones, rooms, transcripts }: ClassifyInput, feedback?: string): string {
  const items = zones.map((z) => ({
    zoneId: z.id,
    room: rooms.find((r) => r.zoneId === z.id)?.room ?? 'Outside',
    zoneCenter: z.center.map(Math.round),
    zoneAreaSqUnits: z.area,
    transcript: transcripts.find((t) => t.zoneId === z.id)?.text || '(no speech recognised)',
  }));
  return [
    'You label the audio clips of a location-triggered audio tour of a building.',
    'Each clip plays when a visitor walks into its trigger zone. For each zone, assign exactly one content category:',
    '- welcome: greets visitors or introduces the tour',
    '- exhibit: describes an artwork, object or display',
    '- directions: tells the visitor where to go next',
    '- safety: warnings, rules, emergency information',
    '- ambient: music, atmosphere or sound with little or no informative speech',
    'Use the transcript first; use the room name only as weak context. If there is no transcript, prefer "ambient" with low confidence.',
    '',
    'Zones (JSON):',
    JSON.stringify(items, null, 2),
    '',
    'Reply with JSON only, no prose, in exactly this shape:',
    '{"labels":[{"zoneId":"<zoneId>","category":"welcome|exhibit|directions|safety|ambient","confidence":0.0,"rationale":"<one short sentence>"}]}',
    'Include every zoneId exactly once. confidence is a number between 0 and 1.',
    feedback ? `\nYour previous reply was invalid: ${feedback}. Fix it.` : '',
  ].join('\n');
}

/** Validation of r9: enforces the fixed category set and full coverage regardless of what the prompt said. */
export function validateLabels(raw: unknown, zones: Zone[]): ContentLabel[] {
  const obj = raw as { labels?: unknown };
  if (!obj || !Array.isArray(obj.labels)) throw new Error('missing "labels" array');
  const out: ContentLabel[] = [];
  for (const z of zones) {
    const hits = (obj.labels as Record<string, unknown>[]).filter((l) => l && l.zoneId === z.id);
    if (hits.length !== 1) throw new Error(`zone ${z.id} must appear exactly once (found ${hits.length})`);
    const l = hits[0];
    const category = String(l.category ?? '').toLowerCase().trim() as Category;
    if (!CATEGORIES.includes(category)) throw new Error(`zone ${z.id}: category "${l.category}" is not one of ${CATEGORIES.join(', ')}`);
    let confidence = Number(l.confidence);
    if (!Number.isFinite(confidence)) throw new Error(`zone ${z.id}: confidence is not a number`);
    confidence = Math.max(0, Math.min(1, confidence));
    out.push({ zoneId: z.id, category, confidence, rationale: String(l.rationale ?? '').slice(0, 300), by: 'model' });
  }
  return out;
}

export async function classifyTranscripts(input: ClassifyInput): Promise<ContentLabel[]> {
  if (input.zones.length === 0) return [];
  let feedback: string | undefined;
  for (let attempt = 0; attempt < 3; attempt++) {
    const reply = await callModel(buildClassifyPrompt(input, feedback));
    try {
      return validateLabels(extractJson(reply), input.zones);
    } catch (e) {
      feedback = (e as Error).message;
    }
  }
  throw new Error(`Model output failed validation three times: ${feedback}`);
}
