// Offline stand-in for callModel (SYSTEMX_FAKE_MODEL=1), used by tests only.
// Deterministic, minimal answers shaped like the real schemas.
export function fakeModel({ role, prompt }) {
  const table = /Table (\w+) \(/.exec(prompt)?.[1] || /Input table names: (\w+)/.exec(prompt)?.[1] || 't';
  const col = /Columns: "([^"]+)"/.exec(prompt)?.[1] || 'id';
  if (role.includes('questions')) {
    if (/Conversation so far:\n\(empty\)/.test(prompt) && /AMBIGUOUS/.test(prompt)) {
      return { clear: false, questions: [{ question: 'Sort ascending or descending?', options: ['ascending', 'descending'] }] };
    }
    return { clear: true, questions: [] };
  }
  if (role.includes('intent')) return { intent: `Sort ${table} by ${col}.` };
  if (role.includes('plan')) return { steps: [{ operation: 'sort_rows', inputs: [table], output: 'result', description: `sort by ${col}` }] };
  if (role.includes('translate (DSL)')) return { script: `result = sort_rows(${table}, ["${col}"], descending=maybe)` }; // invalid on purpose → process 4
  if (role.includes('fix syntax') || role.includes('model_3')) return { script: `result = sort_rows(${table}, ["${col}"], descending=true)` };
  if (role.includes('Python')) {
    const script = /DSL script:\n([\s\S]*?)\n\n/.exec(prompt)?.[1] || '';
    const lines = script.split('\n').map((l) => l.replace(/^\s*\d+\| /, '')).filter(Boolean);
    const tables = (/Input table names: (.*)/.exec(prompt)?.[1] || '').split(', ');
    const code = ['from wrangle import *', ...tables.map((t) => `${t} = load("${t}")`),
      ...lines.flatMap((l) => { const out = l.split('=')[0].trim(); return [l.replace(/\btrue\b/g, 'True').replace(/\bfalse\b/g, 'False').replace(/\bnull\b/g, 'None'), `save("${out}", ${out})`]; })];
    return { python_code: code.join('\n') };
  }
  throw new Error(`fake model: unknown role ${role}`);
}
