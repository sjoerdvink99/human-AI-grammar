// Shared types. Each type is named after a design identifier (without its version).
// Imported by both the server and the client.

/** video_1 (artifact visual): the uploaded video plus frames sampled from it in the browser. */
export interface VideoInfo {
  file: string; // file name inside the project directory
  mime: string;
  duration: number; // seconds
  width: number;
  height: number;
}
export interface Frame {
  id: string; // e.g. "f012"
  t: number; // seconds into the video
  file: string; // frames/<id>.jpg
}

/** transcript_1 (artifact language): timed transcript segments. */
export interface TranscriptSegment {
  start: number;
  end: number;
  text: string;
}

/** steps_1* / steps_2* (artifact record)*: one step of the procedure. */
export interface Step {
  id: string;
  title: string;
  description: string;
  start: number;
  end: number;
}

/** thumbnail_candidates_1* (artifact visual)*: frames model_2 selected for a step. */
export interface ThumbnailCandidates {
  stepId: string;
  frameIds: string[]; // ranked, best first
  reason: string;
}

/** objects_1* / objects_2* (artifact language)*: the objects (tools, materials, parts) used in the video. */
export interface TutorialObject {
  id: string;
  name: string;
  note: string;
}

/** object_frames_1* (selection visual)*: a frame in which an object is visible. */
export interface ObjectFrame {
  objectId: string;
  frameId: string;
}

/** object_regions_1* / object_regions_2* (selection spatial)*: where the object is in that frame. */
export interface ObjectRegion {
  objectId: string;
  frameId: string;
  box: [number, number, number, number]; // x0, y0, x1, y1, normalised to 0..1
}

/** step_objects_1* / step_objects_2* (artifact record)*: the objects used in each step. */
export interface StepObjects {
  stepId: string;
  objectIds: string[];
}

/** dependencies_1/2/3 (artifact graph): step B depends on step A. */
export interface DependencyEdge {
  from: string; // stepId
  to: string; // stepId
  objects: string[]; // objectIds shared through this edge
  manual?: boolean; // added by the human
}
export interface DependencyGraph {
  nodes: string[]; // stepIds
  edges: DependencyEdge[];
}

export type ProcessStatus = 'idle' | 'running' | 'done' | 'error';
export interface ProcessState {
  status: ProcessStatus;
  message: string;
}

export interface Project {
  id: string;
  name: string;
  createdAt: string;
  video_1: VideoInfo | null;
  frames: Frame[];
  transcript_1: TranscriptSegment[];

  // process 1
  steps_1: Step[] | null; // model version, kept for "reset"
  thumbnail_candidates_1: ThumbnailCandidates[] | null;
  // process 2
  objects_1: TutorialObject[] | null;
  object_frames_1: ObjectFrame[] | null;
  object_regions_1: ObjectRegion[] | null;
  // process 3
  step_objects_1: StepObjects[] | null;
  dependencies_1: DependencyGraph | null;

  // process 4 (human-edited versions; null until the first edit, when the editor copies the v1 value)
  steps_2: Step[] | null;
  thumbnails_1: Record<string, string>; // stepId -> frameId
  objects_2: TutorialObject[] | null;
  step_objects_2: StepObjects[] | null;
  object_images_1: Record<string, string>; // objectId -> frameId
  object_regions_2: ObjectRegion[] | null;
  dependencies_2: DependencyGraph | null; // recomposed by tool_2
  dependencies_3: DependencyGraph | null; // edited by the human

  processes: { p1: ProcessState; p2: ProcessState; p3: ProcessState };
}
