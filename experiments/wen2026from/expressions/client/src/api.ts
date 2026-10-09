// Thin client for the model endpoints (one per [model op] in process 1).
import type { CompanionChoice, QuestionKind, SceneSpec, Soundscape, SoundPrompt } from '../../shared/types.ts';

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
  return json as T;
}

export const api = {
  question: (b: { kind: QuestionKind; support_need: string; environment_preference?: string; sound_preference?: string }) =>
    post<{ question: string }>('/api/model1/question', b).then((r) => r.question),
  compose: (b: { support_need: string; environment_preference: string; sound_preference: string; companion_preference: string }) =>
    post<{ scene_spec: SceneSpec }>('/api/model1/compose', b).then((r) => r.scene_spec),
  skyboxPrompt: (scene_spec: SceneSpec) =>
    post<{ skybox_prompt: string }>('/api/model2/skybox-prompt', { scene_spec }).then((r) => r.skybox_prompt),
  soundPrompt: (scene_spec: SceneSpec, skybox_prompt: string) =>
    post<{ sound_prompt: SoundPrompt }>('/api/model3/sound-prompt', { scene_spec, skybox_prompt }).then((r) => r.sound_prompt),
  companion: (scene_spec: SceneSpec, skybox_prompt: string, sound_prompt: SoundPrompt) =>
    post<{ companion_choice: CompanionChoice }>('/api/model4/companion', { scene_spec, skybox_prompt, sound_prompt }).then(
      (r) => r.companion_choice,
    ),
  skybox: (skybox_prompt: string) => post<{ svg: string }>('/api/model5/skybox', { skybox_prompt }).then((r) => r.svg),
  soundscape: (sound_prompt: SoundPrompt) =>
    post<{ soundscape: Soundscape }>('/api/model6/soundscape', { sound_prompt }).then((r) => r.soundscape),
};
