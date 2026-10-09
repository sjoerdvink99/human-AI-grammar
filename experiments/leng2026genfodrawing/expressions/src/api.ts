// Client for model operations. Every call goes to /api/op/<name>, which calls server/ops.ts → callModel().
export async function op<T>(name: string, body: unknown): Promise<T> {
  const res = await fetch(`/api/op/${name}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
  return json.result as T;
}
