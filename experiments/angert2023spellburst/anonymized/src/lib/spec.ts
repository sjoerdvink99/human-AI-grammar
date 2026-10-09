// Parsing and validation of `artifact formal` (Vega-Lite JSON). Shared by server and client.
import { compile } from 'vega-lite';
import type { Code } from './types';

export function parseSpec(code: Code): Record<string, unknown> {
  let spec: unknown;
  try {
    spec = JSON.parse(code);
  } catch (e) {
    throw new Error(`Invalid JSON: ${(e as Error).message}`);
  }
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) throw new Error('Spec must be a JSON object');
  return spec as Record<string, unknown>;
}

/** Throws with a readable message if the code is not a compilable Vega-Lite spec. */
export function validateSpec(code: Code): void {
  const spec = parseSpec(code);
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    compile(spec as any);
  } catch (e) {
    throw new Error(`Vega-Lite compile error: ${(e as Error).message}`);
  }
}

export function pretty(spec: unknown): Code {
  return JSON.stringify(spec, null, 2);
}
