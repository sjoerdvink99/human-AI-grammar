export async function api<T>(url: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(url, {
    method: opts.method ?? (opts.body ? 'POST' : 'GET'),
    headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error ?? res.statusText);
  return data as T;
}

const PKEY = 'participantId';
export function getParticipant(): string {
  let p = localStorage.getItem(PKEY);
  if (!p) {
    p = newParticipantId();
    localStorage.setItem(PKEY, p);
  }
  return p;
}
export function newParticipantId(): string {
  return 'P-' + Math.random().toString(36).slice(2, 8).toUpperCase();
}
export function setParticipant(p: string) {
  localStorage.setItem(PKEY, p);
}

export function download(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}
