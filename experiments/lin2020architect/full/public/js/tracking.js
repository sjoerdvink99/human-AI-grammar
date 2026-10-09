// tool_1 — AR scene understanding and tracking.
//  extract:   (camera_feed + virtual_scene + calibration) -> planes*      (Build mode)
//  translate: object_boxes* -> object_poses*  see shared/geometry.js boxesToPoses (Play mode)
//
// In a browser there is no ARCore/ARKit plane finder, so horizontal surfaces come from three sources:
//   1. the floor, located by the device calibration (camera height + tilt), always present;
//   2. the top surface of every placed proxy that affords 'support' (tables, altars, chests…);
//   3. surfaces the assistant confirmed with the "Add surface" tool at a given height.
import { modelHeight } from './shared/library.js';

export const FLOOR_SIZE = 12;

/** @returns {{id:string, kind:'floor'|'surface', height:number, center:{x:number,z:number}, size:{w:number,d:number}, sourceUid?:string}[]} */
export function extractPlanes(virtualScene, surfaces, resolve) {
  const planes = [{ id: 'floor', kind: 'floor', height: 0, center: { x: 0, z: 0 }, size: { w: FLOOR_SIZE, d: FLOOR_SIZE } }];
  for (const placed of virtualScene.proxies) {
    const def = resolve(placed.proxyId);
    if (!def || !def.affordances.includes('support')) continue;
    const s = placed.scale || 1;
    planes.push({
      id: `top-${placed.uid}`,
      kind: 'surface',
      height: placed.position.y + modelHeight(def.parts) * s,
      center: { x: placed.position.x, z: placed.position.z },
      size: { w: 0.7 * s, d: 0.5 * s },
      rotationY: placed.rotationY || 0,
      sourceUid: placed.uid,
    });
  }
  for (const s of surfaces) planes.push({ ...s, kind: 'surface' });
  return planes;
}
