import type { Detection, FrameAnnotation, GroundingParams, Project, SoundPrediction, SoundScore, VideoMeta } from '../../shared/types';
import type { Decomposed } from './tools/decompose';

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(body.error ?? res.statusText);
  }
  return res.json();
}
const post = <T>(url: string, body: unknown) =>
  fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => json<T>(r));

export const api = {
  listProjects: () => fetch('/api/projects').then((r) => json<(VideoMeta & { keyframes: number })[]>(r)),
  getProject: (id: string) => fetch(`/api/projects/${id}`).then((r) => json<Project>(r)),
  createProject: (file: File, d: Decomposed) => {
    const fd = new FormData();
    fd.append('meta', JSON.stringify({ video: d.video, frames: d.frames, audioClips: d.audioClips }));
    fd.append('video', file, file.name);
    d.frameBlobs.forEach((b, i) => fd.append(`frame_${i}`, b, `${i}.jpg`));
    d.spectrogramBlobs.forEach((b, i) => fd.append(`spec_${i}`, b, `${i}.png`));
    return fetch('/api/projects', { method: 'POST', body: fd }).then((r) => json<Project>(r));
  },
  saveAnnotations: (id: string, body: { keyframeAnnotations?: FrameAnnotation[]; frameAnnotations?: FrameAnnotation[]; vocabulary?: string[] }) =>
    fetch(`/api/projects/${id}/annotations`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) =>
      json<{ ok: true; versions: number }>(r),
    ),
  undo: (id: string) => post<FrameAnnotation[]>(`/api/projects/${id}/undo`, {}),
  // model_1 extract
  detect: (id: string, frameIndex: number, force = false) => post<Detection[]>(`/api/projects/${id}/detect`, { frameIndex, force }),
  // model_2 assign
  tag: (id: string, frameIndex: number, objectTypes: string[], force = false) =>
    post<SoundPrediction[]>(`/api/projects/${id}/tag`, { frameIndex, objectTypes, force }),
  // model_3 evaluate
  ground: (id: string, frameIndex: number, detections: Detection[], soundPredictions: SoundPrediction[], force = false) =>
    post<SoundScore[]>(`/api/projects/${id}/ground`, { frameIndex, detections, soundPredictions, force }),
  // model_3 train
  train: (id: string) => post<{ scheduled: boolean }>(`/api/projects/${id}/train`, {}),
  training: (id: string) =>
    fetch(`/api/projects/${id}/training`).then((r) => json<{ running: boolean; error: string | null; grounding: GroundingParams | null }>(r)),
};
