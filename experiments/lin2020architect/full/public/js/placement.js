// tool_3 — raycasting and touch-based virtual object placement.
// (virtual_scene + planes + selected_proxy + placement) -> virtual_scene'
import { screenToRay, intersectHorizontal } from './shared/geometry.js';

/** Raycast a normalized screen point against the detected planes; nearest hit wins. */
export function raycastPlanes(u, v, planes, pose, { excludeSourceUid } = {}) {
  const ray = screenToRay(u, v, pose);
  let best = null;
  for (const plane of planes) {
    if (excludeSourceUid && plane.sourceUid === excludeSourceUid) continue;
    const hit = intersectHorizontal(ray, plane.height);
    if (!hit) continue;
    // test against the (possibly rotated) rectangle of the plane
    const dx = hit.x - plane.center.x, dz = hit.z - plane.center.z;
    const r = -(plane.rotationY || 0);
    const lx = dx * Math.cos(r) + dz * Math.sin(r);
    const lz = -dx * Math.sin(r) + dz * Math.cos(r);
    if (Math.abs(lx) > plane.size.w / 2 || Math.abs(lz) > plane.size.d / 2) continue;
    if (!best || hit.distance < best.distance) best = { ...hit, planeId: plane.id };
  }
  return best;
}

/** placement -> add a proxy to virtual_scene. */
export function placeProxy(scene, { uid, proxyId, hit, mappedClass = null, rotationY = 0 }) {
  const placed = {
    uid,
    proxyId,
    position: { x: hit.x, y: hit.y, z: hit.z },
    rotationY,
    scale: 1,
    planeId: hit.planeId,
    mappedClass,
  };
  scene.proxies.push(placed);
  return placed;
}

export function moveProxy(placed, hit) {
  placed.position = { x: hit.x, y: hit.y, z: hit.z };
  placed.planeId = hit.planeId;
}

export function rotateProxy(placed, deltaRad) {
  placed.rotationY = ((placed.rotationY || 0) + deltaRad) % (Math.PI * 2);
}

export function scaleProxy(placed, factor) {
  placed.scale = Math.max(0.2, Math.min(5, (placed.scale || 1) * factor));
}

export function removeProxy(scene, uid) {
  // proxies resting on the removed proxy drop to the floor
  for (const p of scene.proxies) {
    if (p.planeId === `top-${uid}`) { p.position = { ...p.position, y: 0 }; p.planeId = 'floor'; }
  }
  scene.proxies = scene.proxies.filter((p) => p.uid !== uid);
}
