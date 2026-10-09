// Offline stand-in for callModel, used only when MOCK_MODEL=1 (tests and UI walkthroughs without the CLI).
export function mockModel({ role, prompt, schema }) {
  const h = (s) => { let x = 0; for (const c of String(s)) x = (x * 31 + c.charCodeAt(0)) >>> 0; return x; };
  if (!schema) return `[mock ${role}] Response to: ${prompt.slice(-120).replace(/\s+/g, ' ')}`;
  if (schema.title === 'embedding') {
    const ids = [...prompt.matchAll(/^\[([^\]]+)\]/gm)].map((m) => m[1]);
    return { vectors: ids.map((id) => ({ id, values: Array.from({ length: 12 }, (_, i) => ((h(id + i) % 100) / 100)) })) };
  }
  if (schema.title === 'evaluation') {
    const crit = [...prompt.matchAll(/^- \[([^\]]+)\]/gm)].map((m) => m[1]);
    const labels = [...prompt.matchAll(/^### Output ([A-Z])\n([^\n]*)/gm)].map((m) => [m[1], m[2]]);
    return { criteria: crit.map((cid) => ({ criterion_id: cid, explanation: `Mock comparison for ${cid}: Output ${labels[0]?.[0]} is ${role === 'alt_evaluator' ? 'similar' : 'stronger'}.`,
      ratings: labels.map(([l, text]) => ({ output: l, score: 1 + (h(cid + l + text + role) % 5), evidence: [text.split(' ').slice(0, 3).join(' ')] })) })) };
  }
  if (schema.title === 'criteria_review') {
    return { suggestions: [{ type: 'refine', criterion_ids: [], reason: 'Mock suggestion: make the description more specific.', criteria: [{ name: 'Specific clarity', description: 'Every sentence states one concrete idea in plain words.' }] }] };
  }
  return {};
}
