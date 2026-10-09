// Validation of generated Vega-Lite specs with the real compiler (part of tool_2).
import * as vl from 'vega-lite';

export function validateSpec(specText: string): { valid: boolean; errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  let spec: unknown;
  try { spec = JSON.parse(specText); } catch (e) { return { valid: false, errors: [`JSON parse error: ${(e as Error).message}`], warnings }; }
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) return { valid: false, errors: ['Spec must be a JSON object'], warnings };
  const logger = {
    level: () => logger, warn: (...a: unknown[]) => { warnings.push(a.join(' ')); return logger; },
    info: () => logger, debug: () => logger, error: (...a: unknown[]) => { errors.push(a.join(' ')); return logger; },
  };
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    vl.compile(spec as any, { logger: logger as any });
  } catch (e) {
    errors.push((e as Error).message);
  }
  return { valid: errors.length === 0, errors, warnings };
}
