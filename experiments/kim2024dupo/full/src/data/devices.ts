import type { Device } from '../types';

export const DESKTOP: Device = { name: 'Desktop', kind: 'desktop', width: 720, height: 420 };

export const DEVICE_PRESETS: Device[] = [
  DESKTOP,
  { name: 'Tablet (portrait)', kind: 'tablet', width: 480, height: 560 },
  { name: 'Phone (portrait)', kind: 'phone', width: 320, height: 480 },
  { name: 'Phone (landscape)', kind: 'phone', width: 520, height: 280 },
  { name: 'Watch', kind: 'watch', width: 200, height: 200 },
];

export const isSmall = (d: Device) => d.width < 420;
export const isPortrait = (d: Device) => d.height > d.width * 1.1;
