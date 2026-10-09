import type { ImageMode, StyleLibrary } from '../shared/types.ts';

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data as T;
}

export const api = {
  keywords: (source: string) => post<{ subjects: string[]; tones: string[] }>('/api/keywords', { source }),
  expand: (keyword: string, kind: 'subject' | 'tone') => post<{ items: string[] }>('/api/expand', { keyword, kind }),
  image: (input: string, mode: ImageMode) => post<{ svg: string }>('/api/image', { input, mode }),
  embed: (text: string) => post<{ vector: number[] }>('/api/embed', { text }),
  library: async () => {
    const res = await fetch('/api/library');
    return (await res.json()) as { library: StyleLibrary | null; building: boolean; error: string | null };
  },
  rebuildLibrary: () => post<{ library: StyleLibrary | null; building: boolean; error: string | null }>('/api/library/rebuild', {}),
};
