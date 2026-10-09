async function post(path, body) {
  const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `request failed (${res.status})`);
  return data;
}

export const api = {
  library: () => fetch('/api/library').then((r) => r.json()),
  generate: (body) => post('/api/generate', body),
  regenerate: (body) => post('/api/regenerate', body),
  concept: (body) => post('/api/concept', body),
  expression: (body) => post('/api/expression', body),
};
