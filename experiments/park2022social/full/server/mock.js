// Deterministic offline stand-in for the model (MODEL_PROVIDER=mock). Used by tests.
let n = 0;
export async function mockModel(prompt) {
  n++;
  if (prompt.includes('Expand these seeds')) {
    const count = Number(prompt.match(/into (\d+) distinct/)?.[1] || 4);
    return JSON.stringify(Array.from({ length: count }, (_, i) => ({ username: `member_${i + 1}`, description: `Mock member ${i + 1} who likes the topic.` })));
  }
  if (prompt.includes('Write one new top-level post')) return JSON.stringify({ title: `Mock post ${n}`, body: 'A mock body.' });
  const first = prompt.match(/The first item must be from ([a-z0-9_]+)/)?.[1] || 'member_1';
  return JSON.stringify([
    { author: first, text: `Mock reply ${n}a`, replyTo: 0 },
    { author: 'member_2', text: `Mock reply ${n}b`, replyTo: 1 },
  ]);
}
