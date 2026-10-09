// Application state shared by the desktop UI and the in-VR panels.
import type { ApplyRecord } from '../shared/sceneOps';
import type { Action, AssetLabel, Suggestion } from '../shared/types';

/** One `suggestion_widget`: a suggestion with its `actions` (all versions kept) and apply state. */
export interface WidgetItem {
  suggestion: Suggestion;
  status: 'translating' | 'ready' | 'error' | 'regenerating';
  actionVersions: Action[][]; // actions_1, actions_2, ... (latest last)
  warnings: string[];
  error?: string;
  applied: ApplyRecord | null;
  notes: string[];
}

/** One round of process 2: a request and the suggestions it produced. */
export interface Round {
  id: number;
  request: string;
  sceneViewId?: string;
  sceneViewUrl: string;
  status: 'generating' | 'ready' | 'error';
  error?: string;
  items: WidgetItem[];
}

export const store = {
  rounds: [] as Round[],
  voice: { state: 'idle' as 'idle' | 'recording' | 'transcribing', error: '' },
  request: '',
  selectedObjectId: null as string | null,
  labels: [] as AssetLabel[],
  category: null as string | null,
  toast: '',
};

export const latestActions = (w: WidgetItem): Action[] | undefined => w.actionVersions[w.actionVersions.length - 1];

const listeners = new Set<() => void>();
export function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
let queued = false;
export function emit() {
  if (queued) return;
  queued = true;
  queueMicrotask(() => {
    queued = false;
    listeners.forEach((f) => f());
  });
}

let toastTimer: number | undefined;
export function toast(msg: string) {
  store.toast = msg;
  emit();
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    store.toast = '';
    emit();
  }, 5000);
}

export async function api<T>(url: string, body?: unknown, raw?: ArrayBuffer): Promise<T> {
  const res = await fetch(url, {
    method: body !== undefined || raw ? 'POST' : 'GET',
    headers: { 'Content-Type': raw ? 'application/octet-stream' : 'application/json' },
    body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
  });
  const json = await res.json().catch(() => ({ error: res.statusText }));
  if (!res.ok) throw new Error(json.error || res.statusText);
  return json as T;
}
