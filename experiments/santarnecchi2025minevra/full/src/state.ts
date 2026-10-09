// Application state, named after the design's representations.
import type { CandidateImage, EnvironmentId, LibraryHit, PrimitiveModel, RetrievedModel, SearchQuery } from '../shared/types.ts';

export type Slot<T> = { status: 'pending' } | { status: 'done'; value: T } | { status: 'error'; error: string };

/** One run of process 2 (context-aware 3D object generation). */
export interface GenAIRun {
  kind: 'genai';
  id: number;
  prompt: string;
  environment: EnvironmentId;
  phase: 'composing' | 'generating' | 'selecting' | 'removing_background' | 'reconstructing' | 'placing' | 'placed' | 'error';
  augmentedPrompt?: string;
  /** images_1 — four candidates, each arriving independently. */
  images: Slot<CandidateImage>[];
  /** image_1 — the candidate the user picked. */
  image1?: CandidateImage;
  /** image_2 — image_1 with the background removed. */
  image2?: CandidateImage;
  generatedModel?: PrimitiveModel;
  /** uid of the object placed in the scene (genai_scene_1). */
  placedUid?: string;
  error?: string;
}

/** One run of process 3 (context-aware 3D asset retrieval). */
export interface LibraryRun {
  kind: 'library';
  id: number;
  prompt: string;
  environment: EnvironmentId;
  phase: 'composing' | 'searching' | 'selecting' | 'downloading' | 'placing' | 'placed' | 'error';
  searchQuery?: SearchQuery;
  /** thumbnails_1 */
  thumbnails?: LibraryHit[];
  /** thumbnail_1 */
  thumbnail?: LibraryHit;
  retrievedModel?: RetrievedModel;
  /** uid of the object placed in the scene (sketchfab_scene_1). */
  placedUid?: string;
  error?: string;
}

export type Run = GenAIRun | LibraryRun;

export interface AppState {
  /** prompt_1 */
  prompt: string;
  /** Process 1 status (spoken_prompt_1 being captured). */
  voice: { listening: boolean; interim: string; error: string | null };
  run: Run | null;
  /** Earlier rounds, newest first. */
  history: Run[];
}

type Listener = (s: AppState) => void;

export class Store {
  state: AppState = { prompt: '', voice: { listening: false, interim: '', error: null }, run: null, history: [] };
  private listeners: Listener[] = [];
  subscribe(l: Listener) { this.listeners.push(l); }
  update(f: (s: AppState) => void) {
    f(this.state);
    for (const l of this.listeners) l(this.state);
  }
  /** Mutate the run only if it is still the current one (ignores results of cancelled runs). */
  updateRun<R extends Run>(run: R, f: (r: R) => void) {
    if (this.state.run !== run) return false;
    this.update(() => f(run));
    return true;
  }
}

export const isBusy = (r: Run | null) =>
  !!r && !['selecting', 'placed', 'error'].includes(r.phase);
