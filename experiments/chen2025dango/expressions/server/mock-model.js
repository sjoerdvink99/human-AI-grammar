// Offline stand-in for callModel(), enabled with MOCK_MODEL=1 (used by tests only).
export function mockModel({ prompt, schema }) {
  const first = /Table (\w+) —/.exec(prompt)?.[1] ?? 'table';
  const keys = Object.keys(schema.properties ?? {});
  if (keys.includes('questions')) {
    return prompt.includes('User:') ? { questions: [] } : { questions: [{ question: 'How many rows?', options: ['3', '5'], allowFreeText: true }] };
  }
  if (keys.includes('intent')) return { intent: `Keep the first rows of ${first}.` };
  if (keys.includes('steps')) return { steps: [{ goal: 'keep first rows', operation: 'limit', inputs: [first], output: 'first_rows' }] };
  if (keys.includes('python_code')) return { python_code: `# line 1\ntables["first_rows"] = tables["${first}"].head(3)` };
  if (keys.includes('script')) {
    if (prompt.includes('failed the syntax check')) return { script: `first_rows = limit(${first}, 3)` };
    return { script: `first_rows = limit(${first}, "three")` }; // deliberately invalid -> exercises repair
  }
  return {};
}
