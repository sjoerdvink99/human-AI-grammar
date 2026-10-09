// Deterministic stand-in for callModel, used only when MOCK_MODEL=1 (tests, offline demos).
export function mockModel({ prompt, schema }) {
  const props = schema.properties || {};
  const columns = [...prompt.matchAll(/^- (\S+) \((\w+),/gm)].map((m) => ({ name: m[1], type: m[2] }));
  const q = columns.find((c) => c.type === 'quantitative');
  const n = columns.find((c) => c.type !== 'quantitative');
  if (props.candidates) return { candidates: [[n.name, q.name]] };
  if (props.items) {
    const ids = [...prompt.matchAll(/^Chart (\S+) on/gm)].map((m) => m[1]);
    return { items: ids.map((id) => ({ chart: id, query: `show the chart for seed ${id} please` })) };
  }
  const step = prompt.match(/Step \d \((\w+)\)/)[1];
  const count = [...prompt.matchAll(/^candidate (\d+):/gm)].length;
  const value = {
    filters: [], aggregate: { op: 'sum', field: q.name }, mark: 'bar',
    encoding: { x: n.name, y: q.name }, sort: { channel: 'x', order: 'descending' },
  }[step];
  return { results: Array.from({ length: count }, (_, i) => ({ candidate: i, options: [value] })) };
}
