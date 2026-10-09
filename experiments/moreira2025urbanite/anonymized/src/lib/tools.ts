// tool_1 evaluate (P1): deterministic check of the spec r3 → r4.
import type { Spec, SpecVerdict } from '../../shared/types.ts';

export function evaluateSpec(r3: Spec): SpecVerdict {
  const incomplete: string[] = [];
  const inconsistent: string[] = [];
  if (!r3.objective.trim()) incomplete.push('objective is empty');
  if (r3.operations.length === 0) incomplete.push('no operations listed');
  if (!r3.expected_output.trim()) incomplete.push('expected output is not described');
  if (r3.referenced_columns.length === 0) incomplete.push('no columns referenced');
  for (const q of r3.open_questions) incomplete.push(`open question: ${q}`);
  if (r3.dataset_columns.length > 0) {
    const known = new Set(r3.dataset_columns.map((c) => c.toLowerCase()));
    const unknown = r3.referenced_columns.filter((c) => !known.has(c.toLowerCase()));
    if (unknown.length) inconsistent.push(`columns not in dataset: ${unknown.join(', ')}`);
  }
  if (inconsistent.length) return { value: 'inconsistent', reasons: [...inconsistent, ...incomplete] };
  if (incomplete.length) return { value: 'incomplete', reasons: incomplete };
  return { value: 'ready', reasons: [] };
}
