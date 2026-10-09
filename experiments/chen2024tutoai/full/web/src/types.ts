// Typed representations, named after the design identifiers (without versions).

/** transcript: the video's timestamped speech transcript */
export interface TranscriptSegment { start: number; end: number; text: string }

/** video: an instructional video of a physical task */
export interface VideoRep { name: string; url: string; duration: number; width: number; height: number }

/** steps: step descriptions with start and end times */
export interface Step { id: string; description: string; start: number; end: number }

/** A decoded video frame (visual). `key` is the time rounded to 0.1 s. */
export interface Frame { key: string; time: number; dataUrl: string }

/** objects: objects, ingredients, tools and equipment needed for the task */
export interface TutorialObject { id: string; name: string }

/** object_regions: normalised bounding box of an object in a frame */
export interface Box { x: number; y: number; w: number; h: number; score?: number | null }

/** object_regions: objectId -> frameKey -> box (null = not found by detector) */
export type ObjectRegions = Record<string, Record<string, Box | null>>;

/** step_objects: associations between steps and the objects they use */
export interface StepObjects { stepId: string; objectIds: string[] }

/** dependencies: a directed graph of which steps depend on others (edge from -> to: `to` depends on `from`) */
export interface Edge { from: string; to: string; reason?: 'temporal' | 'shared-object' | 'creator' }
export interface Dependencies { nodes: string[]; edges: Edge[] }

/** object_images: cropped images of each object */
export interface ObjectImage { frameKey: string; dataUrl: string }

/** tutorial: the mixed-media tutorial combining steps, objects, images and dependencies */
export interface Tutorial {
  title: string;
  videoName: string;
  objects: { id: string; name: string; image: string | null; usedIn: number[] }[];
  steps: {
    id: string;
    number: number;
    description: string;
    start: number;
    end: number;
    thumbnail: string | null;
    objectIds: string[];
    dependsOn: number[];
  }[];
  edges: { from: number; to: number }[];
}

export type Status = 'idle' | 'running' | 'done' | 'error';
