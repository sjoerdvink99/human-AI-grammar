import type { FurnitureAttributes, ZoneSpec, ZoneType } from '../shared/schemas';
export * from '../shared/schemas';

/** room: artifact spatial — a rectangular room, cm */
export interface Room {
  width: number;
  depth: number;
}

/** one placed piece in a layout (manual_layout, automatic_layout, scaffolded_layout) */
export interface FurnitureItem extends FurnitureAttributes {
  id: string;
}
export type Layout = FurnitureItem[];

/** one wireframe zone (generated_wireframes, drawn_wireframe, wireframes) with its type label */
export interface Zone extends ZoneSpec {
  id: string;
  label: string;
  source: 'generated' | 'drawn';
}

export interface Rect { x: number; y: number; width: number; depth: number }
export interface Point { x: number; y: number }

/** workspaces: artifact spatial* — each workspace is one room with its layouts */
export interface Workspace {
  id: string;
  name: string;
  room: Room;
  manualLayout: Layout;
  automaticLayout: Layout;
  wireframes: Zone[];
  scaffoldedLayout: Layout;
  /** earlier scaffolded-layout rounds, kept when looping back to wireframes */
  scaffoldHistory: { at: number; layout: Layout }[];
}

export type Mode = 'manual' | 'automatic' | 'wireframe';
export type WireStage = 'zones' | 'furniture';
export type LayoutKey = 'manualLayout' | 'automaticLayout' | 'scaffoldedLayout';

export const ZONE_COLORS: Record<ZoneType, string> = {
  sleeping: '#7c9ccf',
  lounge: '#e0a458',
  dining: '#d1735f',
  work: '#6aa88a',
  reading: '#a68ac9',
  storage: '#9a9a9a',
  play: '#e3c84f',
  entry: '#69b3c2',
};
