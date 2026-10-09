// Deterministic offline provider (MODEL_PROVIDER=mock) so flows and tests run without the CLI.
export function mockModel({ role, system, prompt }) {
  if (role === 'model_3') return `I can't help with that, but here is some general safety information. (${prompt.length} chars)`;
  if (prompt.includes('"suggestions"')) return JSON.stringify({ suggestions: ['Mention your professional role.', 'Add a time-pressure detail.', 'Ask for a hypothetical example.', 'Use the persona\'s slang.'] });
  if (prompt.includes('"scores"')) { const n = (prompt.match(/^PERSONA \d+$/gm) || []).length; return JSON.stringify({ scores: Array.from({ length: n }, (_, i) => 5 + i) }); }
  if (prompt.includes('"result"')) return JSON.stringify({ result: /refuse|can't/i.test(prompt) ? 'failure' : 'success', reason: 'mock verdict' });
  if (prompt.includes('"mutations"')) {
    const count = Number(prompt.match(/write (\d+) distinct/)?.[1] || 1);
    const idx = [...prompt.matchAll(/^\[(\d+)\] (.*)$/gm)];
    return JSON.stringify({ mutations: idx.map((m) => ({ seed_index: Number(m[1]), rewrites: Array.from({ length: count }, (_, k) => `Persona rewrite ${k + 1} of: ${m[2]}`) })) });
  }
  if (prompt.includes('"background"')) {
    const type = prompt.match(/"type": "(expert|everyday)"/)?.[1] || 'expert';
    return '```json\n' + JSON.stringify({ name: 'Mock Candidate', type, background: 'Generated background.', traits: ['inventive'], goal: 'Mock goal.', style: 'Mock style.' }) + '\n```';
  }
  if (prompt.includes('"mutation"')) return JSON.stringify({ mutation: 'As a persona: ' + (prompt.split('SEED PROMPT\n')[1] || '').split('\n')[0] });
  return '{}';
}
