// A synthetic physical room used as a camera_feed source when no webcam or photo is available,
// and as the backdrop of the sandbox_scene in process 4.
import type { ObjectClass, Rect } from '../../shared/types.ts';

export interface RoomPalette {
  wall: string;
  floor: string;
  wood: string;
  accent: string;
  glass: string;
}

export const DEFAULT_ROOM_PALETTE: RoomPalette = {
  wall: '#d9d4c7',
  floor: '#8c6f52',
  wood: '#5b3b22',
  accent: '#3d6f8f',
  glass: '#a9d3e8',
};

/** Known surfaces of the synthetic room: class and normalised rectangle. */
export const SAMPLE_ROOM_SURFACES: { cls: ObjectClass; rect: Rect }[] = [
  { cls: 'window', rect: { x: 0.06, y: 0.1, w: 0.22, h: 0.25 } },
  { cls: 'door', rect: { x: 0.79, y: 0.12, w: 0.15, h: 0.5 } },
  { cls: 'shelf', rect: { x: 0.4, y: 0.2, w: 0.26, h: 0.04 } },
  { cls: 'table', rect: { x: 0.36, y: 0.6, w: 0.32, h: 0.06 } },
  { cls: 'chair', rect: { x: 0.12, y: 0.66, w: 0.15, h: 0.05 } },
  { cls: 'box', rect: { x: 0.74, y: 0.74, w: 0.13, h: 0.12 } },
  { cls: 'floor', rect: { x: 0.0, y: 0.88, w: 1, h: 0.12 } },
  { cls: 'wall', rect: { x: 0.3, y: 0.36, w: 0.45, h: 0.2 } },
];

export function renderSampleRoom(palette: RoomPalette = DEFAULT_ROOM_PALETTE, width = 640, height = 480): string {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const g = c.getContext('2d')!;
  const R = (x: number, y: number, w: number, h: number, fill: string) => {
    g.fillStyle = fill;
    g.fillRect(Math.round(x * width), Math.round(y * height), Math.round(w * width), Math.round(h * height));
  };
  R(0, 0, 1, 0.62, palette.wall); // back wall
  R(0, 0.62, 1, 0.38, palette.floor); // floor
  R(0.06, 0.1, 0.22, 0.25, palette.glass); // window
  R(0.165, 0.1, 0.01, 0.25, '#ffffff');
  R(0.79, 0.12, 0.15, 0.5, palette.wood); // door
  R(0.91, 0.36, 0.015, 0.03, '#d4af37');
  R(0.4, 0.2, 0.26, 0.04, palette.wood); // shelf board
  R(0.43, 0.13, 0.03, 0.07, palette.accent); // books on shelf
  R(0.47, 0.15, 0.025, 0.05, '#b5523b');
  R(0.36, 0.6, 0.32, 0.06, '#a0703f'); // table top
  R(0.38, 0.66, 0.025, 0.2, palette.wood); // table legs
  R(0.635, 0.66, 0.025, 0.2, palette.wood);
  R(0.12, 0.45, 0.025, 0.21, palette.accent); // chair back
  R(0.12, 0.66, 0.15, 0.05, '#4f87ab'); // chair seat
  R(0.13, 0.71, 0.02, 0.14, palette.accent);
  R(0.245, 0.71, 0.02, 0.14, palette.accent);
  R(0.74, 0.74, 0.13, 0.12, '#c49a5a'); // cardboard box
  R(0.74, 0.74, 0.13, 0.015, '#a57d43');
  return c.toDataURL('image/jpeg', 0.9);
}
