// [model generate]~ : (seed r1 + request r2) -> raw variants r3 (P1 r3_1, P6 r3_4).
import type { GenRequest } from '../shared/types.ts';
import { entryName, tryParse } from '../shared/js.ts';
import { stripFences } from '../shared/normalize.ts';
import { callModel, extractJson } from './model.ts';

export function buildGeneratePrompt(seed: string, req: GenRequest): string {
  const name = entryName(seed) ?? 'the function';
  return [
    'You write alternative implementations of a JavaScript function.',
    '',
    'Seed program:',
    '```js',
    seed,
    '```',
    '',
    `Instruction from the user: ${req.instruction || '(none — explore diverse but plausible alternatives)'}`,
    req.examples.length ? `Example calls (argument lists) the variants will be run on: ${JSON.stringify(req.examples)}` : '',
    '',
    `Write exactly ${req.count} distinct variants. Rules:`,
    `- Each variant is a complete, self-contained plain JavaScript program (no imports, no require, no module syntax, no I/O).`,
    `- Each variant must define ${name} as its first top-level function, with the same parameters as the seed.`,
    '- Helper functions may follow it. No top-level calls, no console output.',
    '- Make the variants genuinely different from each other (approach, data structures, edge-case handling, style).',
    '',
    'Reply with only a JSON object of the form {"variants": ["<code of variant 1>", "<code of variant 2>", ...]} and nothing else.',
  ]
    .filter((l) => l !== '')
    .join('\n');
}

export async function generateVariants(seed: string, req: GenRequest): Promise<{ variants: string[]; dropped: number }> {
  if (!seed.trim()) throw new Error('seed program is empty');
  if (tryParse(seed).error) throw new Error(`seed does not parse: ${tryParse(seed).error}`);
  const count = Math.max(1, Math.min(20, Math.round(req.count || 6)));
  const reply = await callModel(buildGeneratePrompt(seed, { ...req, count }));
  const json = extractJson(reply) as { variants?: unknown };
  if (!Array.isArray(json.variants)) throw new Error('model reply has no "variants" array');
  // validation of generative output: strings that parse as JavaScript
  const strings = json.variants.filter((v): v is string => typeof v === 'string').map(stripFences);
  const variants = strings.filter((c) => c && !tryParse(c).error);
  return { variants, dropped: json.variants.length - variants.length };
}
