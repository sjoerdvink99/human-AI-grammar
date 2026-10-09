import type { BlogState, MomentRecord, NewMomentRequest, PendingMoment, Profile, SenseRequest, SenseResult } from '../shared/types.ts';

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `${res.status} ${res.statusText}`);
  return data as T;
}

export interface VoiceResult {
  transcript: string;
  audio: string | null; // base64
  mime: string | null;
}

export const api = {
  profile: () => call<Profile>('GET', '/api/profile'),
  p1Questions: (travelPreferences: string) => call<Profile>('POST', '/api/p1/questions', { travelPreferences }),
  p1Options: (interestAnswers: string) => call<Profile>('POST', '/api/p1/options', { interestAnswers }),
  p1Categories: (categories: string[]) => call<Profile>('POST', '/api/p1/categories', { categories }),
  p2Examples: (stylePreferences: string) => call<Profile>('POST', '/api/p2/examples', { stylePreferences }),
  p2WritingChoice: (index: number) => call<Profile>('POST', '/api/p2/writing-choice', { index }),
  p2QuestionExamples: () => call<Profile>('POST', '/api/p2/question-examples'),
  p2QuestionChoice: (index: number) => call<Profile>('POST', '/api/p2/question-choice', { index }),
  sense: (req: SenseRequest) => call<SenseResult>('POST', '/api/sense', req),
  moments: () => call<{ records: MomentRecord[]; pending: PendingMoment[] }>('GET', '/api/moments'),
  newMoment: (req: NewMomentRequest) => call<PendingMoment>('POST', '/api/moments', req),
  dismissPending: (id: string) => call('DELETE', `/api/moments/pending/${id}`),
  deleteMoment: (id: string) => call('DELETE', `/api/moments/${id}`),
  answer: (id: string, v: VoiceResult) => call<MomentRecord>('POST', `/api/moments/${id}/answer`, { answer: v.transcript, audio: v.audio, mime: v.mime }),
  finish: (id: string) => call<MomentRecord>('POST', `/api/moments/${id}/finish`),
  blog: () => call<BlogState>('GET', '/api/blog'),
  blogOptions: () => call<BlogState>('POST', '/api/blog/options'),
  blogSelect: (selectedMoments: string[]) => call<BlogState>('POST', '/api/blog/select', { selectedMoments }),
  blogGenerate: () => call<BlogState>('POST', '/api/blog/generate'),
  blogRevise: (v: VoiceResult) => call<BlogState>('POST', '/api/blog/revise', { revision: v.transcript, audio: v.audio, mime: v.mime }),
  blogCurrent: (index: number) => call<BlogState>('POST', '/api/blog/current', { index }),
};

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}
