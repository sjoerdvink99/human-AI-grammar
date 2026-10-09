// Model steps. Every model call goes through callModel(), so the provider can be swapped in one place.
//   [model_1 assign]  r1 render + r2 layout + r3 sprites + r4 footprints -> r5 style label
//   [model_2 extract] r9 view + r10 scene record + r11 sketch -> r12 screen targets
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { STYLES, type Style, type ScreenTarget, type SceneRecord, type Sketch, type Layout, type Footprint } from '../src/types';

const TMP = resolve('.tmp');

export interface ModelOptions { images?: string[]; timeoutMs?: number }

/** The single provider function: local Claude Code CLI in print mode, JSON output. */
export async function callModel(prompt: string, opts: ModelOptions = {}): Promise<string> {
  mkdirSync(TMP, { recursive: true });
  const files = (opts.images ?? []).map((dataUrl) => {
    const f = join(TMP, `${randomUUID()}.png`);
    writeFileSync(f, Buffer.from(dataUrl.replace(/^data:image\/\w+;base64,/, ''), 'base64'));
    return f;
  });
  const fullPrompt = files.length
    ? `${prompt}\n\nImages (use the Read tool to view them before answering):\n${files.map((f) => `- ${f}`).join('\n')}`
    : prompt;
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', '--output-format', 'json', '--max-turns', String(files.length + 2)];
  if (files.length) args.push('--allowedTools', 'Read', '--add-dir', TMP);
  try {
    const stdout = await new Promise<string>((res, rej) => {
      const child = spawn('claude', args, { env, cwd: TMP, stdio: ['pipe', 'pipe', 'pipe'] });
      let out = '', err = '';
      const timer = setTimeout(() => { child.kill('SIGKILL'); rej(new Error('model timeout')); }, opts.timeoutMs ?? 180_000);
      child.stdout.on('data', (d) => (out += d));
      child.stderr.on('data', (d) => (err += d));
      child.on('error', (e) => { clearTimeout(timer); rej(e); });
      child.on('close', (code) => { clearTimeout(timer); code === 0 ? res(out) : rej(new Error(`claude exited ${code}: ${err || out}`)); });
      child.stdin.end(fullPrompt);
    });
    const envelope = JSON.parse(stdout);
    if (envelope.is_error) throw new Error(`model error: ${envelope.result ?? envelope.subtype}`);
    return String(envelope.result ?? '');
  } finally {
    for (const f of files) rmSync(f, { force: true });
  }
}

/** Pull the first JSON object out of a model reply. */
export function parseJson(text: string): any {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{'), end = body.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('no JSON object in model reply');
  return JSON.parse(body.slice(start, end + 1));
}

// ------------------------------------------------------------------ model_1 assign

export interface AssignInput {
  render: string; // r1
  layout: Layout; // r2
  assets: { id: string; name: string; category: string; style: string; color: string }[]; // r3 (metadata)
  footprints: Footprint[]; // r4
}

export function assignPrompt(input: AssignInput): string {
  const pieces = input.footprints.map((f) => {
    const a = input.assets.find((x) => x.id === f.assetId);
    return `- ${a?.name ?? f.assetId} (${f.category}, colour ${a?.color}) at x=${Math.round(f.bbox.x)}..${Math.round(f.bbox.x + f.bbox.w)} y=${Math.round(f.bbox.y)}..${Math.round(f.bbox.y + f.bbox.h)} cm`;
  });
  return [
    'You are an interior designer. Classify the overall interior style of this room.',
    `Room: ${input.layout.room.width} x ${input.layout.room.depth} cm, seen from above (north is up).`,
    'Furniture in the room:',
    pieces.length ? pieces.join('\n') : '- (empty room)',
    'The attached image is a top-down rendering of the room. Judge style from colours, shapes and mix of pieces,',
    'not from the catalog names alone; if the room mixes styles, pick the one it should move towards.',
    `Answer with JSON only: {"style": one of ${JSON.stringify(STYLES)}, "reason": "<one sentence>"}`,
  ].join('\n');
}

/** Validates r5: must be exactly one of the fixed categories. */
export function validateStyle(raw: any): { style: Style; reason: string } {
  const style = String(raw?.style ?? '').toLowerCase().trim();
  if (!(STYLES as readonly string[]).includes(style)) throw new Error(`invalid style label "${raw?.style}"`);
  return { style: style as Style, reason: String(raw?.reason ?? '') };
}

export async function assignStyle(input: AssignInput) {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return validateStyle(parseJson(await callModel(assignPrompt(input), { images: [input.render] })));
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

// ------------------------------------------------------------------ model_2 extract

export interface ExtractInput { view: string /* r9 */; record: SceneRecord /* r10 */; sketch: Sketch /* r11 */ }

export function extractPrompt(input: ExtractInput): string {
  const { record, sketch } = input;
  const pts = simplify(sketch.points, 24).map((p) => `(${Math.round(p.x)},${Math.round(p.y)})`).join(' ');
  const objs = record.objects.filter((o) => o.screenBox).map((o) =>
    `- ${o.id}: ${o.name} (${o.category}) screen box x=${o.screenBox!.x} y=${o.screenBox!.y} w=${o.screenBox!.w} h=${o.screenBox!.h}`);
  return [
    'A visitor is exploring a 3D walkthrough of a room and sketched a gesture on top of the view to say where to go or what to look at.',
    `The view is ${record.view.width} x ${record.view.height} px, origin top-left. The floor is in the lower part of the view.`,
    'Objects currently visible:',
    objs.length ? objs.join('\n') : '- (none)',
    `Sketch points in drawing order: ${pts}`,
    'Interpret the gesture:',
    '- A stroke along the floor is a path: return its key turning points as "waypoint" targets in order (at most 6), on the floor (below the horizon).',
    '- A circle or tap on an object means "go near it and look at it": return one "waypoint" on the floor in front of that object (between the camera and the object, not on it) and one "look" target with that object\'s id.',
    '- An arrow pointing left/right/up means turn or walk that way.',
    'Never put a waypoint inside an object\'s screen box footprint on the floor; stay on free floor.',
    'Answer with JSON only: {"targets":[{"x":<px>,"y":<px>,"kind":"waypoint"|"look","objectId":"<optional id>"}],"interpretation":"<short sentence>"}',
    'The attached image is the current view.',
  ].join('\n');
}

/** Validates r12: screen-space targets inside the view, known object ids only. */
export function validateTargets(raw: any, record: SceneRecord): { targets: ScreenTarget[]; interpretation: string } {
  if (!Array.isArray(raw?.targets)) throw new Error('targets missing');
  const ids = new Set(record.objects.map((o) => o.id));
  const targets: ScreenTarget[] = raw.targets.slice(0, 8).flatMap((t: any) => {
    const x = Number(t.x), y = Number(t.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return [];
    const kind = t.kind === 'look' ? 'look' : 'waypoint';
    const objectId = typeof t.objectId === 'string' && ids.has(t.objectId) ? t.objectId : undefined;
    return [{ x: Math.min(record.view.width, Math.max(0, x)), y: Math.min(record.view.height, Math.max(0, y)), kind, objectId }];
  });
  if (!targets.length) throw new Error('no valid targets');
  return { targets, interpretation: String(raw.interpretation ?? '') };
}

export async function extractTargets(input: ExtractInput) {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return validateTargets(parseJson(await callModel(extractPrompt(input), { images: [input.view] })), input.record);
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

function simplify<T>(pts: T[], max: number): T[] {
  if (pts.length <= max) return pts;
  const step = (pts.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => pts[Math.round(i * step)]);
}
