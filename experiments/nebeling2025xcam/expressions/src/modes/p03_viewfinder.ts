// Process 3: (scene_1 + camera_1) -> [human specify] -> viewfinder_gesture_1 (instruction spatial)
//   -> [tool_1 select] -> gesture_targets_1 (selection spatial) -> [tool_1 modify] -> camera_4 -> [tool_1 translate] -> view_3
import * as THREE from 'three';
import type { AppContext, Mode } from '../context';
import type { CameraPanel } from '../ui';
import { el, section, slider } from '../ui';
import { frameSphere } from '../camera';
import { GoalFollower } from './common';
import type { Vec3 } from '../state';

/** viewfinder_gesture: a rectangle in scene-view pixels */
interface ViewfinderGesture {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
/** gesture_targets: objects framed by the gesture + their bounding sphere */
interface GestureTargets {
  objectIds: string[];
  center: Vec3;
  radius: number;
  direction: Vec3;
}

/** [tool_1 select]: objects whose centre projects inside the rectangle. */
export function objectsInRect(ctx: AppContext, g: ViewfinderGesture): GestureTargets {
  const r = ctx.overviewCanvas.getBoundingClientRect();
  const [xa, xb] = [Math.min(g.x0, g.x1), Math.max(g.x0, g.x1)];
  const [ya, yb] = [Math.min(g.y0, g.y1), Math.max(g.y0, g.y1)];
  const ids: string[] = [];
  const box = new THREE.Box3();
  for (const o of ctx.sim.objects) {
    if (o.kind === 'marker') continue;
    const c = ctx.sim.bounds(o.id).center.clone();
    const p = c.clone().project(ctx.overviewCam);
    const sx = ((p.x + 1) / 2) * r.width;
    const sy = ((1 - p.y) / 2) * r.height;
    if (p.z < 1 && sx >= xa && sx <= xb && sy >= ya && sy <= yb) {
      ids.push(o.id);
      box.expandByObject(o.root);
    }
  }
  // direction: ray from the director's eye through the rectangle centre
  const ndc = new THREE.Vector2((((xa + xb) / 2) / r.width) * 2 - 1, -(((ya + yb) / 2) / r.height) * 2 + 1);
  const rc = new THREE.Raycaster();
  rc.setFromCamera(ndc, ctx.overviewCam);
  const dir = rc.ray.direction.clone();
  if (ids.length) {
    const s = box.getBoundingSphere(new THREE.Sphere());
    return { objectIds: ids, center: [s.center.x, s.center.y, s.center.z], radius: s.radius, direction: [dir.x, dir.y, dir.z] };
  }
  // empty frame: frame the floor area under the rectangle
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const hit = rc.ray.intersectPlane(plane, new THREE.Vector3()) ?? ctx.controls.target.clone();
  const dist = ctx.overviewCam.position.distanceTo(hit);
  const ang = ((Math.max(xb - xa, yb - ya) / r.height) * ctx.overviewCam.fov * Math.PI) / 180;
  return { objectIds: [], center: [hit.x, hit.y, hit.z], radius: Math.max(0.5, Math.tan(ang / 2) * dist), direction: [dir.x, dir.y, dir.z] };
}

export function viewfinderMode(ctx: AppContext, panel: CameraPanel): Mode {
  const follower = new GoalFollower(ctx, 3);
  let drag: ViewfinderGesture | null = null;
  let fov = 40;
  const rectEl = el('div', { class: 'gesture-rect' });
  const info = el('div', { class: 'mono small' }, 'Drag a frame over the scene view.');

  return {
    key: 'viewfinder',
    label: 'Viewfinder',
    processes: 'P3',
    hint: 'Drag a viewfinder frame over what you want to shoot. The camera reproduces that framing from your point of view. Right-drag to orbit.',
    orbitLeft: false,
    mount(side) {
      panel.label.textContent = 'view_3';
      ctx.overviewCanvas.parentElement!.append(rectEl);
      side.append(panel.el, section('Viewfinder gesture', el('p', { class: 'muted small' }, 'Objects inside your frame become the gesture targets; the camera looks along your viewing direction and fits them.'), slider('Lens fov', 15, 80, 1, fov, (v) => (fov = v), undefined, '°').row, info));
    },
    unmount() {
      rectEl.remove();
      follower.stop();
    },
    overview: {
      down(e) {
        if (e.button !== 0) return;
        const r = ctx.overviewCanvas.getBoundingClientRect();
        drag = { x0: e.clientX - r.left, y0: e.clientY - r.top, x1: e.clientX - r.left, y1: e.clientY - r.top };
      },
      move(e) {
        if (!drag) return;
        const r = ctx.overviewCanvas.getBoundingClientRect();
        drag.x1 = e.clientX - r.left;
        drag.y1 = e.clientY - r.top;
        Object.assign(rectEl.style, {
          display: 'block',
          left: `${Math.min(drag.x0, drag.x1)}px`,
          top: `${Math.min(drag.y0, drag.y1)}px`,
          width: `${Math.abs(drag.x1 - drag.x0)}px`,
          height: `${Math.abs(drag.y1 - drag.y0)}px`,
        });
      },
      up() {
        if (!drag) return;
        const g = drag;
        drag = null;
        rectEl.style.display = 'none';
        if (Math.abs(g.x1 - g.x0) < 10 || Math.abs(g.y1 - g.y0) < 10) return;
        const targets = objectsInRect(ctx, g);
        const names = targets.objectIds.map((id) => ctx.sim.get(id)!.name);
        info.textContent = `gesture_targets: ${names.length ? names.join(', ') : '(no objects — framing the floor area)'}`;
        // [tool_1 modify] -> camera_4
        follower.setGoal(frameSphere(targets.center, targets.radius, targets.direction, fov, 16 / 9, 1.05), 'P3 viewfinder');
      },
    },
    update(dt) {
      follower.update(dt);
    },
    render() {
      panel.render();
    },
  };
}
