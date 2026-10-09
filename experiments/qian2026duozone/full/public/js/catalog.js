// Shared between browser and server (pure data + geometry helpers, no DOM).

/** Virtual XR space: a wall in front of the user, units are centimetres. */
export const SPACE = { w: 320, h: 170, eye: { x: 160, y: 80 } };

/** Fixed app catalog — recommended_apps must come from this set (categorical). */
export const APP_CATALOG = [
  { id: 'browser', name: 'Web Browser', icon: '🌐', aspect: 1.4 },
  { id: 'email', name: 'Email', icon: '✉️', aspect: 1.3 },
  { id: 'calendar', name: 'Calendar', icon: '📅', aspect: 1.2 },
  { id: 'chat', name: 'Team Chat', icon: '💬', aspect: 0.7 },
  { id: 'code', name: 'Code Editor', icon: '⌨️', aspect: 1.5 },
  { id: 'terminal', name: 'Terminal', icon: '🖥️', aspect: 1.6 },
  { id: 'docs', name: 'Documents', icon: '📄', aspect: 0.8 },
  { id: 'sheets', name: 'Spreadsheet', icon: '📊', aspect: 1.6 },
  { id: 'slides', name: 'Slides', icon: '📽️', aspect: 1.7 },
  { id: 'notes', name: 'Notes', icon: '🗒️', aspect: 0.8 },
  { id: 'pdf', name: 'PDF Reader', icon: '📕', aspect: 0.75 },
  { id: 'videocall', name: 'Video Call', icon: '📹', aspect: 1.7 },
  { id: 'music', name: 'Music Player', icon: '🎵', aspect: 1.0 },
  { id: 'files', name: 'File Manager', icon: '📁', aspect: 1.3 },
  { id: 'photo', name: 'Photo Editor', icon: '🖼️', aspect: 1.5 },
  { id: 'maps', name: 'Maps', icon: '🗺️', aspect: 1.2 },
  { id: 'whiteboard', name: 'Whiteboard', icon: '🧑‍🏫', aspect: 1.5 },
  { id: 'weather', name: 'Weather', icon: '⛅', aspect: 1.0 },
];
export const APP_IDS = APP_CATALOG.map((a) => a.id);
export const appById = (id) => APP_CATALOG.find((a) => a.id === id);

/** zone_templates: predefined spatial layouts of zones (cells as fractions of the zone). */
export const ZONE_TEMPLATES = [
  { id: 'single', name: 'Single', w: 70, h: 50, cells: [{ id: 'c1', rx: 0, ry: 0, rw: 1, rh: 1 }] },
  {
    id: 'columns2', name: 'Two columns', w: 110, h: 55,
    cells: [{ id: 'c1', rx: 0, ry: 0, rw: 0.5, rh: 1 }, { id: 'c2', rx: 0.5, ry: 0, rw: 0.5, rh: 1 }],
  },
  {
    id: 'columns3', name: 'Three columns', w: 150, h: 50,
    cells: [0, 1, 2].map((i) => ({ id: `c${i + 1}`, rx: i / 3, ry: 0, rw: 1 / 3, rh: 1 })),
  },
  {
    id: 'grid2x2', name: '2 × 2 grid', w: 110, h: 80,
    cells: [
      { id: 'c1', rx: 0, ry: 0, rw: 0.5, rh: 0.5 }, { id: 'c2', rx: 0.5, ry: 0, rw: 0.5, rh: 0.5 },
      { id: 'c3', rx: 0, ry: 0.5, rw: 0.5, rh: 0.5 }, { id: 'c4', rx: 0.5, ry: 0.5, rw: 0.5, rh: 0.5 },
    ],
  },
  {
    id: 'mainSide', name: 'Main + side stack', w: 130, h: 70,
    cells: [
      { id: 'c1', rx: 0, ry: 0, rw: 0.65, rh: 1 },
      { id: 'c2', rx: 0.65, ry: 0, rw: 0.35, rh: 0.5 }, { id: 'c3', rx: 0.65, ry: 0.5, rw: 0.35, rh: 0.5 },
    ],
  },
  {
    id: 'rows2', name: 'Two rows', w: 70, h: 80,
    cells: [{ id: 'c1', rx: 0, ry: 0, rw: 1, rh: 0.5 }, { id: 'c2', rx: 0, ry: 0.5, rw: 1, rh: 0.5 }],
  },
];
export const templateById = (id) => ZONE_TEMPLATES.find((t) => t.id === id);

export const DEFAULT_CONSTRAINTS = {
  minCellW: 25, // cm
  minCellH: 20,
  maxZoneW: 180,
  maxZoneH: 110,
  reachRadius: 150, // max distance of any zone corner from the eye point
  gap: 2,
};

// ---------- geometry ----------
export const clone = (o) => JSON.parse(JSON.stringify(o));
export const cellKey = (zoneId, cellId) => `${zoneId}/${cellId}`;

export function cellRect(zone, cell, gap = 2) {
  return {
    x: zone.x + cell.rx * zone.w + gap / 2,
    y: zone.y + cell.ry * zone.h + gap / 2,
    w: cell.rw * zone.w - gap,
    h: cell.rh * zone.h - gap,
  };
}
export const center = (r) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
export function intersects(a, b) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}
/** Yaw (degrees) that turns an element at horizontal position x toward the user. */
export function yawFor(rect) {
  const dx = center(rect).x - SPACE.eye.x;
  return Math.max(-18, Math.min(18, -dx * 0.12));
}
