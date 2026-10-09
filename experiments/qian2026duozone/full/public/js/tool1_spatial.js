// tool_1 = XR interface and spatial interaction engine (deterministic).
// Every function works on a "scene" {zones, windows, occlusion} so the same engine drives
// the live workspace (processes 4/5) and an editable proposal (process 3).
import {
  SPACE, templateById, cellRect, center, intersects, yawFor, clone, appById, cellKey,
} from './catalog.js';
import { makeWindow, uid } from './state.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function zoneFromTemplate(templateId, kind, cx, cy) {
  const t = templateById(templateId);
  const z = { id: uid('z'), kind, templateId, w: t.w, h: t.h, x: 0, y: 0, cells: clone(t.cells) };
  z.x = clamp(cx - z.w / 2, 0, SPACE.w - z.w);
  z.y = clamp(cy - z.h / 2, 0, SPACE.h - z.h);
  z.yaw = yawFor(z);
  return z;
}

export function cellAt(scene, pt) {
  for (const zone of [...scene.zones].reverse()) {
    for (const cell of zone.cells) {
      const r = cellRect(zone, cell);
      if (pt.x >= r.x && pt.x <= r.x + r.w && pt.y >= r.y && pt.y <= r.y + r.h) return { zone, cell };
    }
  }
  return null;
}

/** Snap / resize / reorient every window that belongs to a zone so it fills its cell. */
export function syncZoneWindows(scene, zone) {
  zone.yaw = yawFor(zone);
  for (const w of scene.windows) {
    if (w.zoneId !== zone.id) continue;
    const cell = zone.cells.find((c) => c.id === w.cellId);
    if (!cell) { w.zoneId = w.cellId = null; continue; }
    Object.assign(w, cellRect(zone, cell));
    w.yaw = zone.yaw;
  }
}

/** [tool_1 modify] on drop of a window: snap into the cell under the pointer, or leave free. */
export function snapWindow(scene, win, pt, prev) {
  const hit = cellAt(scene, pt);
  if (!hit) {
    win.zoneId = win.cellId = null;
    win.yaw = yawFor(win);
    return null;
  }
  const occupant = scene.windows.find((w) => w !== win && w.zoneId === hit.zone.id && w.cellId === hit.cell.id);
  if (occupant) {
    // swap: the occupant takes the dragged window's previous place
    if (prev?.zoneId) { occupant.zoneId = prev.zoneId; occupant.cellId = prev.cellId; }
    else { occupant.zoneId = occupant.cellId = null; Object.assign(occupant, { x: prev.x, y: prev.y, w: prev.w, h: prev.h }); occupant.yaw = yawFor(occupant); }
    const oz = scene.zones.find((z) => z.id === occupant.zoneId);
    if (oz) syncZoneWindows(scene, oz);
  }
  win.zoneId = hit.zone.id;
  win.cellId = hit.cell.id;
  syncZoneWindows(scene, hit.zone);
  return hit;
}

export function moveWindow(win, x, y) {
  win.x = clamp(x, 0, SPACE.w - win.w);
  win.y = clamp(y, 0, SPACE.h - win.h);
  win.yaw = yawFor(win);
}

export function resizeWindow(win, w, h) {
  win.w = clamp(w, 15, SPACE.w - win.x);
  win.h = clamp(h, 10, SPACE.h - win.y);
}

/** Move a zone together with the windows grouped in it. */
export function moveZone(scene, zone, x, y) {
  zone.x = clamp(x, 0, SPACE.w - zone.w);
  zone.y = clamp(y, 0, SPACE.h - zone.h);
  syncZoneWindows(scene, zone);
}

export function resizeZone(scene, zone, w, h, constraints) {
  const cols = new Set(zone.cells.map((c) => c.rx.toFixed(3))).size;
  const rows = new Set(zone.cells.map((c) => c.ry.toFixed(3))).size;
  const minW = Math.max(...zone.cells.map((c) => (constraints.minCellW + constraints.gap) / c.rw), cols * 10);
  const minH = Math.max(...zone.cells.map((c) => (constraints.minCellH + constraints.gap) / c.rh), rows * 10);
  zone.w = clamp(w, minW, Math.min(constraints.maxZoneW, SPACE.w - zone.x));
  zone.h = clamp(h, minH, Math.min(constraints.maxZoneH, SPACE.h - zone.y));
  syncZoneWindows(scene, zone);
}

export function removeZone(scene, zone) {
  scene.zones = scene.zones.filter((z) => z !== zone);
  for (const w of scene.windows) if (w.zoneId === zone.id) { w.zoneId = w.cellId = null; w.yaw = yawFor(w); }
}

// ---------- occlusion-free areas (process 5) ----------

/** [tool_1 evaluate] → the occlusion zones a rectangle overlaps (drives overlap_warning). */
export function findOcclusionOverlaps(scene, rect) {
  return (scene.occlusion || []).filter((o) => intersects(o, rect));
}

/** The element that actually moves when something intrudes: a snapped window moves with its zone. */
export function intruderOf(scene, item) {
  if (item.zoneId) return scene.zones.find((z) => z.id === item.zoneId) || item;
  return item;
}

/** [tool_1 modify] move an intruding window/zone aside so it no longer overlaps any clear area. */
export function pushAside(scene, item) {
  const target = intruderOf(scene, item);
  const isZone = !!target.cells;
  for (let iter = 0; iter < 8; iter++) {
    const hits = findOcclusionOverlaps(scene, target);
    if (!hits.length) return true;
    const o = hits[0];
    const m = 3;
    const options = [
      { dx: o.x - m - (target.x + target.w), dy: 0 },
      { dx: o.x + o.w + m - target.x, dy: 0 },
      { dx: 0, dy: o.y - m - (target.y + target.h) },
      { dx: 0, dy: o.y + o.h + m - target.y },
    ].filter(({ dx, dy }) => target.x + dx >= 0 && target.x + dx + target.w <= SPACE.w && target.y + dy >= 0 && target.y + dy + target.h <= SPACE.h)
      .sort((a, b) => Math.hypot(a.dx, a.dy) - Math.hypot(b.dx, b.dy));
    if (!options.length) return false;
    const { dx, dy } = options[0];
    if (isZone) moveZone(scene, target, target.x + dx, target.y + dy);
    else moveWindow(target, target.x + dx, target.y + dy);
  }
  return !findOcclusionOverlaps(scene, target).length;
}

/** After a clear area is placed or resized, move every intruder aside (zones first, then free windows). */
export function clearOcclusions(scene) {
  for (const z of scene.zones) pushAside(scene, z);
  for (const w of scene.windows) if (!w.zoneId) pushAside(scene, w);
}

// ---------- AI proposal (processes 2 and 3) ----------

/** [tool_1 translate] optimized_zones + app_assignments → suggested_workspace (ghost windows in cells). */
export function translateToWorkspace(optimizedZones, assignments) {
  const zones = clone(optimizedZones).map((z) => ({ ...z, yaw: yawFor(z) }));
  const windows = [];
  for (const z of zones) {
    for (const c of z.cells) {
      const app = assignments[cellKey(z.id, c.id)];
      if (!app || !appById(app)) continue;
      const w = makeWindow(app, cellRect(z, c));
      w.zoneId = z.id; w.cellId = c.id; w.yaw = z.yaw;
      windows.push(w);
    }
  }
  return { zones, windows, occlusion: [] };
}

/**
 * [tool_1 modify] suggested_workspace + app_decisions → confirmed_workspace, committed to the live scene.
 * Recommendation zones are replaced by the proposal's zones; an app already open is moved, not duplicated.
 */
export function commitWorkspace(live, suggested, decisions) {
  const proposal = clone(suggested);
  const recIds = new Set(live.zones.filter((z) => z.kind === 'recommendation').map((z) => z.id));
  for (const w of live.windows) if (recIds.has(w.zoneId)) { w.zoneId = w.cellId = null; }
  live.zones = live.zones.filter((z) => !recIds.has(z.id)).concat(proposal.zones.map((z) => ({ ...z, kind: 'recommendation', confirmed: true })));
  const placed = [];
  for (const pw of proposal.windows) {
    const d = decisions[pw.id] || 'keep';
    if (d === 'remove') continue;
    const app = typeof d === 'object' && d.swap ? d.swap : pw.app;
    let w = live.windows.find((x) => x.app === app && !placed.includes(x));
    if (!w) { w = makeWindow(app); live.windows.push(w); }
    w.zoneId = pw.zoneId; w.cellId = pw.cellId;
    placed.push(w);
  }
  for (const z of live.zones) syncZoneWindows(live, z);
  clearOcclusions(live);
  return { zones: live.zones.filter((z) => z.confirmed), windows: placed };
}

export function isCentral(rect) {
  const c = center(rect);
  return Math.hypot(c.x - SPACE.eye.x, c.y - SPACE.eye.y) < 60 ? 'center' : 'periphery';
}
