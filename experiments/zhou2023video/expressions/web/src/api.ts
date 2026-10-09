import type { Animation } from '../../shared/animations';
import type { CmasAction } from '../../shared/cmas';
import type { Assessment, StepId, TrainingVideo, VideoAsset } from '../../shared/types';
import type { ExtractedVideo } from './frames';

export interface Meta {
  actions: CmasAction[];
  animations: Animation[];
  steps: { id: StepId; label: string }[];
}

async function j<T>(res: Response): Promise<T> {
  const body = await res.json();
  if (!res.ok) throw new Error(body.error ?? res.statusText);
  return body as T;
}

export const api = {
  meta: () => fetch('/api/meta').then((r) => j<Meta>(r)),
  trainingVideos: () => fetch('/api/training-videos').then((r) => j<TrainingVideo[]>(r)),
  setExemplars: (ids: string[]) =>
    fetch('/api/exemplars', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids }) }).then((r) => j<TrainingVideo[]>(r)),
  deleteTrainingVideo: (id: string) => fetch(`/api/training-videos/${id}`, { method: 'DELETE' }).then((r) => j(r)),
  assessments: () => fetch('/api/assessments').then((r) => j<Assessment[]>(r)),
  assessment: (id: string) => fetch(`/api/assessments/${id}`).then((r) => j<Assessment>(r)),
  retry: (id: string) => fetch(`/api/assessments/${id}/retry`, { method: 'POST' }).then((r) => j<Assessment>(r)),
  deleteAssessment: (id: string) => fetch(`/api/assessments/${id}`, { method: 'DELETE' }).then((r) => j(r)),
  finalGrade: (id: string, grade: number) =>
    fetch(`/api/assessments/${id}/final-grade`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ grade }) }).then((r) => j<Assessment>(r)),

  async upload<T>(endpoint: 'training-videos' | 'assessments', file: File, video: ExtractedVideo, extra: Record<string, unknown>): Promise<T> {
    const { id } = await fetch('/api/uploads', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ originalName: file.name, ...video, ...extra }),
    }).then((r) => j<{ id: string }>(r));
    return fetch(`/api/${endpoint}/${id}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file }).then((r) => j<T>(r));
  },
};

export const videoUrl = (v: VideoAsset) => `/media/videos/${v.fileName}`;
export const frameUrl = (v: VideoAsset, i = 0) => `/media/frames/${v.id}/${v.keyframes[i]?.file}`;
