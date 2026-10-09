// Application state, one field per representation identifier in design.json (version dropped).
import type { CompanionChoice, SceneSpec, Soundscape, SoundPrompt } from '../../shared/types.ts';
import type { Soundwave } from './tools/audio.ts';
import type { SkyboxCubemap } from './tools/cubemap.ts';
import type { VrSanctuary } from './tools/sanctuary.ts';

export interface Process1State {
  support_need?: string;
  environment_question?: string;
  environment_preference?: string;
  sound_question?: string;
  sound_preference?: string;
  companion_question?: string;
  companion_preference?: string;
  scene_spec?: SceneSpec;
  skybox_prompt?: string;
  sound_prompt?: SoundPrompt;
  companion_choice?: CompanionChoice;
  /** skybox_hdr: equirectangular panorama (SVG source + rasterised canvas) */
  skybox_hdr?: { svg: string; canvas: HTMLCanvasElement };
  skybox_cubemap?: SkyboxCubemap;
  soundscape?: Soundscape;
  soundwave?: Soundwave;
  vr_sanctuary?: VrSanctuary;
}

export interface Turn {
  /** utterance_n: what the person said (transcript of the spoken instruction) */
  utterance: string;
  /** reply_n: what the companion said back (spoken aloud) */
  reply: string;
}

export const state: { p1: Process1State; p2: { turns: Turn[] } } = {
  p1: {},
  p2: { turns: [] },
};
