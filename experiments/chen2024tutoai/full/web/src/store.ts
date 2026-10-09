// Application state, one field per design identifier (version suffix kept where
// the design has several versions, so earlier versions remain available).
import { useSyncExternalStore } from 'react';
import type {
  Dependencies, Frame, ObjectImage, ObjectRegions, Status, Step, StepObjects,
  TranscriptSegment, Tutorial, TutorialObject, VideoRep,
} from './types';

export type TransformId =
  | 'P1.1' | 'P1.2' | 'P2.1' | 'P2.2' | 'P3.1' | 'P3.2'
  | 'P4.1' | 'P4.2' | 'P4.3' | 'P4.4' | 'P4.5' | 'P4.6' | 'P4.7' | 'P4.8';

export interface AppState {
  phase: 'upload' | 'extract' | 'review';
  title: string;
  video_1: VideoRep | null;
  videoFile: File | null;
  transcript_1: TranscriptSegment[];
  /** decoded frames referenced by key from the visual collections */
  frames: Record<string, Frame>;
  steps_1: Step[] | null;
  steps_2: Step[] | null;
  thumbnail_candidates_1: Record<string, string[]> | null;
  thumbnails_1: Record<string, string>;
  objects_1: TutorialObject[] | null;
  objects_2: TutorialObject[] | null;
  object_frames_1: Record<string, string[]> | null;
  /** frames the creator captured from the player for objects/steps without candidates */
  creator_frames: Record<string, string[]>;
  object_regions_1: ObjectRegions | null;
  object_regions_2: ObjectRegions | null;
  step_objects_1: StepObjects[] | null;
  step_objects_2: StepObjects[] | null;
  object_images_1: Record<string, ObjectImage>;
  dependencies_1: Dependencies | null;
  dependencies_2: Dependencies | null;
  dependencies_3: Dependencies | null;
  tutorial_1: Tutorial | null;
  status: Partial<Record<TransformId, { status: Status; progress?: number; error?: string }>>;
  task: number;
  tasksDone: Record<number, 'done' | 'skipped'>;
}

export const initialState: AppState = {
  phase: 'upload',
  title: '',
  video_1: null,
  videoFile: null,
  transcript_1: [],
  frames: {},
  steps_1: null,
  steps_2: null,
  thumbnail_candidates_1: null,
  thumbnails_1: {},
  objects_1: null,
  objects_2: null,
  object_frames_1: null,
  creator_frames: {},
  object_regions_1: null,
  object_regions_2: null,
  step_objects_1: null,
  step_objects_2: null,
  object_images_1: {},
  dependencies_1: null,
  dependencies_2: null,
  dependencies_3: null,
  tutorial_1: null,
  status: {},
  task: 0,
  tasksDone: {},
};

let state: AppState = initialState;
const listeners = new Set<() => void>();

export const getState = () => state;
export function setState(patch: Partial<AppState> | ((s: AppState) => Partial<AppState>)) {
  const p = typeof patch === 'function' ? patch(state) : patch;
  state = { ...state, ...p };
  listeners.forEach((l) => l());
}
export function setStatus(id: TransformId, s: { status: Status; progress?: number; error?: string }) {
  setState((st) => ({ status: { ...st.status, [id]: s } }));
}
export function addFrames(frames: Frame[]) {
  setState((st) => {
    const next = { ...st.frames };
    frames.forEach((f) => { next[f.key] = f; });
    return { frames: next };
  });
}
const subscribe = (l: () => void) => { listeners.add(l); return () => listeners.delete(l); };
export function useAppState(): AppState {
  return useSyncExternalStore(subscribe, getState);
}
