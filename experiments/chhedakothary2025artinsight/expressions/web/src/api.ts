import { useCallback, useEffect, useState } from 'react';
import type { Artwork, DescriptionStyle, RecordingRequest, UseRecording } from '../../shared/types';

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, init);
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || `HTTP ${r.status}`);
  return body as T;
}
const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

export const api = {
  list: () => req<Artwork[]>('/api/artworks'),
  get: (id: string) => req<Artwork>(`/api/artworks/${id}`),
  create: (photo: File, artwork_prompt: string) => {
    const fd = new FormData();
    fd.append('artwork_photo', photo);
    fd.append('artwork_prompt', artwork_prompt);
    return req<Artwork>('/api/artworks', { method: 'POST', body: fd });
  },
  generate: (id: string, artwork_prompt: string) => req<Artwork>(`/api/artworks/${id}/generate`, json('POST', { artwork_prompt })),
  setStyle: (id: string, description_style: DescriptionStyle) =>
    req<Artwork>(`/api/artworks/${id}/description-style`, json('PUT', { description_style })),
  setRecordingRequest: (id: string, recording_request: RecordingRequest) =>
    req<Artwork>(`/api/artworks/${id}/recording-request`, json('PUT', { recording_request })),
  uploadRecording: (id: string, wav: Blob) =>
    req<Artwork>(`/api/artworks/${id}/audio-recording`, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: wav }),
  setUseRecording: (id: string, use_recording: UseRecording) =>
    req<Artwork>(`/api/artworks/${id}/use-recording`, json('PUT', { use_recording })),
};

/** Keeps an artwork fresh: polls the server so steps done elsewhere (model, tool, the recorder) show up. */
export function useArtwork(id: string) {
  const [artwork, setArtwork] = useState<Artwork | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const refresh = useCallback(() => api.get(id).then(setArtwork, (e) => setLoadError(e.message)), [id]);
  useEffect(() => {
    void refresh();
    const t = setInterval(refresh, 2000);
    return () => clearInterval(t);
  }, [refresh]);
  return { artwork, setArtwork, loadError };
}
