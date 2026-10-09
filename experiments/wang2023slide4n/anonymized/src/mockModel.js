// Deterministic stand-in for tests and offline demos (MOCK_MODEL=1). Not used by default.
export function mockModel(role, prompt) {
  const ids = [...prompt.matchAll(/\[cell (\S+?)\]/g)].map((m) => m[1]);
  const uniq = [...new Set(ids)];
  if (role === 'model_1 storyline') {
    const half = Math.ceil(uniq.length / 2);
    return { title: 'Mock presentation', subtitle: 'Generated offline', sections: [
      { heading: 'Data preparation', goal: 'Show how data is loaded', cellIds: uniq.slice(0, half) },
      { heading: 'Results', goal: 'Show findings', cellIds: uniq.slice(half) },
    ] };
  }
  if (role === 'model_2 narrative') {
    return { slides: [
      { heading: 'Data preparation', bullets: ['Load the data', 'Clean it'], notes: 'Talk about the data.' },
      { heading: 'Results', bullets: ['Key result one', 'Key result two'], notes: 'Talk about results.' },
    ] };
  }
  const slideIds = [...new Set([...prompt.matchAll(/\[slide (\S+?)\]/g)].map((m) => m[1]))];
  return { explanations: slideIds.map((slideId) => ({ slideId, text: `This code does the work for ${slideId}.` })) };
}
