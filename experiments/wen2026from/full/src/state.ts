// Application state for both processes, named after design.json identifiers.
import type * as THREE from "three";
import type { CompanionChoice, SceneSpec, SoundPrompt, Soundscape, ChatTurn } from "../shared/types.ts";
import type { VRSanctuary } from "./vr/sanctuary.ts";

export interface SanctuaryState {
  // Process 1: the Companion Manager dialogue
  support_need?: string;
  environment_question?: string;
  environment_preference?: string;
  sound_question?: string;
  sound_preference?: string;
  companion_question?: string;
  companion_preference?: string;
  // Process 1: the generation pipeline
  scene_spec?: SceneSpec;
  skybox_prompt?: string;
  sound_prompt?: SoundPrompt;
  companion_choice?: CompanionChoice;
  skybox_hdr?: string; // SVG equirectangular panorama
  skybox_cubemap?: THREE.WebGLCubeRenderTarget;
  soundscape?: Soundscape;
  soundwave?: AudioBuffer;
  vr_sanctuary?: VRSanctuary;
  // Process 2: conversation rounds (utterance_1 → reply_1 → utterance_1 …), kept so earlier rounds stay visible
  conversation: ChatTurn[];
}

export const state: SanctuaryState = { conversation: [] };
