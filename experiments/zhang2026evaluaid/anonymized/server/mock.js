// Offline stand-in for callModel(), enabled with MOCK_MODEL=1 (used by tests / demos without the CLI).
export function mockResponse({ schema, prompt }) {
  const keys = Object.keys(schema.properties);
  if (keys.includes('aspects')) {
    const ids = [...prompt.matchAll(/- \[(c\d+)\]/g)].map((m) => m[1]);
    return { aspects: ids.map((id) => ({ criterionId: id, question: `Does the document address criterion ${id}?` })) };
  }
  if (keys.includes('evidence')) {
    const aspectIds = [...prompt.matchAll(/- \[(a\d+)\]/g)].map((m) => m[1]);
    const body = prompt.split('"""')[1] || '';
    const sentences = body.match(/[^.!?\n]+[.!?]/g) || [];
    return { evidence: aspectIds.map((id, i) => ({ aspectId: id, quote: (sentences[i * 2] || '').trim() })) };
  }
  if (keys.includes('vectors')) {
    const n = (prompt.match(/### Text/g) || []).length;
    return { vectors: Array.from({ length: n }, (_, i) => Array.from({ length: 24 }, (_, j) => ((i + 1) * (j + 3)) % 7 / 6)) };
  }
  if (keys.includes('explanation')) return { explanation: 'Mock explanation of the selected passage.' };
  if (keys.includes('drafts')) return { drafts: ['Mock draft one.', 'Mock draft two.', 'Mock draft three.'] };
  throw new Error('No mock for schema');
}
