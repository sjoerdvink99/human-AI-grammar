import type { FloorPlan } from './types';

/** Bundled example r1: a small museum. Units are arbitrary plan units (≈ cm/2). */
export const samplePlan: FloorPlan = {
  name: 'Sample museum',
  width: 1000,
  height: 600,
  rooms: [
    { id: 'lobby', name: 'Lobby', polygon: [[0, 350], [350, 350], [350, 600], [0, 600]] },
    { id: 'gallery_a', name: 'Gallery A', polygon: [[0, 0], [350, 0], [350, 350], [0, 350]] },
    { id: 'corridor', name: 'Corridor', polygon: [[350, 0], [500, 0], [500, 600], [350, 600]] },
    { id: 'gallery_b', name: 'Gallery B', polygon: [[500, 0], [1000, 0], [1000, 300], [500, 300]] },
    { id: 'sculpture', name: 'Sculpture Hall', polygon: [[500, 300], [1000, 300], [1000, 600], [500, 600]] },
  ],
  doors: [
    { id: 'd1', x: 175, y: 350, rooms: ['lobby', 'gallery_a'] },
    { id: 'd2', x: 350, y: 475, rooms: ['lobby', 'corridor'] },
    { id: 'd3', x: 350, y: 175, rooms: ['gallery_a', 'corridor'] },
    { id: 'd4', x: 500, y: 150, rooms: ['corridor', 'gallery_b'] },
    { id: 'd5', x: 500, y: 450, rooms: ['corridor', 'sculpture'] },
  ],
};
