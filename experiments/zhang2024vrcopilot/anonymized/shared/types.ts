// Types named after the design's representations (identifier without version).

/** Scene canvas size in scene units (r1/r11/r16/r33/r36 live in this space). */
export const SCENE_W = 1000;
export const SCENE_H = 625;

/** A vector primitive inside an object's local 100×100 box. */
export type Shape =
  | { type: 'rect'; x: number; y: number; w: number; h: number; rx?: number; fill: string; stroke?: string; strokeWidth?: number; opacity?: number }
  | { type: 'circle'; cx: number; cy: number; r: number; fill: string; stroke?: string; strokeWidth?: number; opacity?: number }
  | { type: 'ellipse'; cx: number; cy: number; rx: number; ry: number; fill: string; stroke?: string; strokeWidth?: number; opacity?: number }
  | { type: 'polygon'; points: number[]; fill: string; stroke?: string; strokeWidth?: number; opacity?: number }
  | { type: 'path'; d: string; fill: string; stroke?: string; strokeWidth?: number; opacity?: number }
  | { type: 'line'; x1: number; y1: number; x2: number; y2: number; fill: string; stroke?: string; strokeWidth?: number; opacity?: number };

export interface Rect { x: number; y: number; w: number; h: number }

/** r6 (artifact record)* — a generated object candidate. */
export interface ObjectRecord { name: string; category: string; shapes: Shape[] }

/** r7/r8/r9/r10 (artifact visual) — a rendered visual kept in the library. */
export interface Visual extends ObjectRecord { id: string }

/** r1/r11/r16/r33/r36 element — an object placed on the scene. */
export interface SceneObject extends Rect, ObjectRecord { id: string; regionId?: string }

/** r15 (artifact record)* — generated scene object with placement. */
export interface SceneObjectRecord extends Rect, ObjectRecord { regionId?: string }

/** Fixed label set for layout regions (r22/r28/r30: label categorical). */
export const LABELS = [
  'sky', 'ground', 'grass', 'water', 'mountain', 'tree', 'plant', 'building', 'house', 'road',
  'person', 'animal', 'vehicle', 'furniture', 'cloud', 'sun', 'object',
] as const;
export type Label = (typeof LABELS)[number];

/** r21/r27/r29 element + its label. */
export interface LayoutRegion extends Rect { id: string; label: Label; description: string }

/** r20 (artifact record)* — generated layout region. */
export interface LayoutRecord extends Rect { label: Label; description: string }

/** r31 (instruction categorical). */
export const STYLES = ['flat', 'pastel', 'night', 'monochrome', 'retro'] as const;
export type Style = (typeof STYLES)[number];

/** r37 (selection categorical). */
export const ARRANGE_OPS = [
  'align-left', 'align-center', 'align-right', 'align-top', 'align-middle', 'align-bottom',
  'distribute-horizontal', 'distribute-vertical', 'same-size', 'bring-to-front', 'send-to-back',
] as const;
export type ArrangeOp = (typeof ARRANGE_OPS)[number];

/** r5 (instruction record). */
export interface ObjectRequest { subject: string; attributes: string[]; style: string; count: number }
/** r14 (instruction record). */
export interface SceneRequest { theme: string; elements: string[]; style: string }
/** r19 (instruction record). */
export interface LayoutRequest { theme: string; elements: string[] }
/** r26 (instruction record). */
export interface RegionRequest { label: Label; description: string }

export type ExtractKind = 'object' | 'scene' | 'layout' | 'region';
export interface ExtractResultMap { object: ObjectRequest; scene: SceneRequest; layout: LayoutRequest; region: RegionRequest }

/** r32 (instruction record)* — per-region generation request. */
export interface RegionInstruction extends Rect { regionId: string; label: Label; description: string; style: Style }
