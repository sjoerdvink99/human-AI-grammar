// Client for the model endpoints (each one is a model operation in design.json).
import type { ActionVector } from '../shared/actions.ts';
import type { NarrationPrompt } from '../shared/tools.ts';
import type { CharId, Point, Portrait, Setting, Track, UserMotion } from '../shared/types.ts';

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data as T;
}

export const api = {
  expandSetting: (setting: Setting) => post<{ setting: Setting }>('/api/setting/expand', { setting }).then((r) => r.setting),
  portraits: (setting: Setting) => post<{ portraits: Portrait[] }>('/api/portraits', { setting }).then((r) => r.portraits),
  extractAction: (motion: UserMotion) => post<{ action: ActionVector }>('/api/motion/extract', { motion }).then((r) => r.action),
  assignActiveFromMotion: (motion: UserMotion, action: ActionVector) =>
    post<{ active: CharId }>('/api/motion/active', { motion, action }).then((r) => r.active),
  proactive: (b: { action: ActionVector; active: CharId; start: Record<CharId, Point>; frames: number; user?: UserMotion }) =>
    post<{ track: Track }>('/api/motion/proactive', b).then((r) => r.track),
  reactive: (b: { action: ActionVector; active: CharId; start: Record<CharId, Point>; frames: number; activeTrack: Track; user?: UserMotion }) =>
    post<{ track: Track }>('/api/motion/reactive', b).then((r) => r.track),
  narrate: (narrationPrompt: NarrationPrompt) => post<{ sentence: string }>('/api/narrate', { narrationPrompt }).then((r) => r.sentence),
  generateSentence: (sentencePrompt: string) =>
    post<{ sentence: string }>('/api/sentence/generate', { sentencePrompt }).then((r) => r.sentence),
  embedSentence: (sentence: string) => post<{ embedding: ActionVector }>('/api/sentence/embed', { sentence }).then((r) => r.embedding),
  assignActiveFromSentence: (setting: Setting, sentence: string, action: ActionVector) =>
    post<{ active: CharId }>('/api/sentence/active', { setting, sentence, action }).then((r) => r.active),
};
