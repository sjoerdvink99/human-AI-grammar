// tool_4: web-based 3D visualization. Composes mesh + bounding boxes into map_view and,
// when `focusId` changes, modifies the view into focused_map_view.
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { BoundingBox, CameraPose, MeshData, typeColor } from "./api";

type Props = {
  mesh: MeshData | null;
  poses: Record<string, CameraPose>;
  boxes: BoundingBox[];
  focusId?: string | null;
  height?: number | string;
};

function labelSprite(text: string, color: string): THREE.Sprite {
  const c = document.createElement("canvas");
  const ctx = c.getContext("2d")!;
  ctx.font = "bold 36px system-ui, sans-serif";
  const w = Math.ceil(ctx.measureText(text).width) + 24;
  c.width = w;
  c.height = 52;
  ctx.font = "bold 36px system-ui, sans-serif";
  ctx.fillStyle = "rgba(20,20,24,0.8)";
  ctx.fillRect(0, 0, w, 52);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 8, 52);
  ctx.fillStyle = "#fff";
  ctx.fillText(text, 16, 38);
  const tex = new THREE.CanvasTexture(c);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, sizeAttenuation: false }));
  s.renderOrder = 10;
  s.userData.aspect = w / 52;
  return s;
}

export default function MapView({ mesh, poses, boxes, focusId, height = 520 }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const ctx = useRef<{
    renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera;
    controls: OrbitControls; dynamic: THREE.Group; boxGroup: THREE.Group; sceneScale: number;
    anim?: { from: THREE.Vector3; to: THREE.Vector3; tFrom: THREE.Vector3; tTo: THREE.Vector3; t0: number };
  } | null>(null);
  const [showPoints, setShowPoints] = useState(false);
  const [showPath, setShowPath] = useState(true);

  // renderer setup once
  useEffect(() => {
    const el = host.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.setClearColor(0x1d2027);
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(55, 1, 0.01, 1000);
    camera.position.set(0, 8, 12);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    const dynamic = new THREE.Group();
    const boxGroup = new THREE.Group();
    scene.add(dynamic, boxGroup);
    ctx.current = { renderer, scene, camera, controls, dynamic, boxGroup, sceneScale: 1 };

    const resize = () => {
      const w = el.clientWidth, h = el.clientHeight;
      renderer.setSize(w, h);
      camera.aspect = w / Math.max(h, 1);
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    let raf = 0;
    const tick = () => {
      const c = ctx.current!;
      if (c.anim) {
        const k = Math.min(1, (performance.now() - c.anim.t0) / 700);
        const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
        camera.position.lerpVectors(c.anim.from, c.anim.to, e);
        controls.target.lerpVectors(c.anim.tFrom, c.anim.tTo, e);
        if (k >= 1) c.anim = undefined;
      }
      controls.update();
      renderer.render(scene, camera);
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      renderer.dispose();
      el.removeChild(renderer.domElement);
      ctx.current = null;
    };
  }, []);

  // mesh, points, camera path
  useEffect(() => {
    const c = ctx.current;
    if (!c) return;
    c.dynamic.clear();
    const centers = Object.values(poses).map((p) => new THREE.Vector3(...(p.center as [number, number, number])));
    if (mesh && mesh.faces.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(mesh.vertices, 3));
      g.setAttribute("color", new THREE.Float32BufferAttribute(mesh.colors, 3));
      g.setIndex(mesh.faces);
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
      c.dynamic.add(m);
    }
    if (mesh && showPoints) {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(mesh.points, 3));
      g.setAttribute("color", new THREE.Float32BufferAttribute(mesh.point_colors, 3));
      c.dynamic.add(new THREE.Points(g, new THREE.PointsMaterial({ size: 3, sizeAttenuation: false, vertexColors: true })));
    }
    if (showPath && centers.length > 1) {
      const g = new THREE.BufferGeometry().setFromPoints(centers);
      c.dynamic.add(new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0xffd400 })));
    }
    // frame the scene once data is in
    const bb = new THREE.Box3();
    if (mesh && mesh.vertices.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(mesh.vertices, 3));
      g.computeBoundingBox();
      bb.union(g.boundingBox!);
    }
    centers.forEach((p) => bb.expandByPoint(p));
    if (!bb.isEmpty()) {
      const size = bb.getSize(new THREE.Vector3()).length();
      const center = bb.getCenter(new THREE.Vector3());
      c.sceneScale = size;
      if (!c.anim && !focusId) {
        c.controls.target.copy(center);
        c.camera.position.copy(center).add(new THREE.Vector3(0, size * 0.8, size * 0.6));
      }
      c.camera.near = size / 1000;
      c.camera.far = size * 20;
      c.camera.updateProjectionMatrix();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mesh, poses, showPoints, showPath]);

  // bounding boxes (with highlight of the focused one)
  useEffect(() => {
    const c = ctx.current;
    if (!c) return;
    c.boxGroup.clear();
    for (const b of boxes) {
      const col = typeColor(b.object_type);
      const focused = b.id === focusId;
      const g = new THREE.BoxGeometry(...b.size);
      const grp = new THREE.Group();
      grp.position.set(...b.center);
      grp.rotation.y = -b.yaw; // yaw measured from +X towards +Z
      grp.add(new THREE.LineSegments(new THREE.EdgesGeometry(g),
        new THREE.LineBasicMaterial({ color: focused ? 0xffffff : col, depthTest: false })));
      grp.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({
        color: col, transparent: true, opacity: focused ? 0.45 : 0.22, depthWrite: false,
      })));
      c.boxGroup.add(grp);
      const s = labelSprite(b.object_type, col);
      const h = 0.035; // screen-relative label height
      s.scale.set(h * s.userData.aspect, h, 1);
      s.center.set(0.5, 0);
      s.position.set(b.center[0], b.center[1] + b.size[1] / 2, b.center[2]);
      c.boxGroup.add(s);
    }
  }, [boxes, focusId]);

  // focus: tool_4 modify -> focused_map_view
  useEffect(() => {
    const c = ctx.current;
    const b = boxes.find((x) => x.id === focusId);
    if (!c || !b) return;
    const target = new THREE.Vector3(...b.center);
    const ext = Math.max(...b.size, c.sceneScale * 0.03);
    // look from the camera that first saw the facility, so the view matches the annotation
    const pose = poses[String(b.frames_used[0])];
    const dir = pose
      ? new THREE.Vector3(...(pose.center as [number, number, number])).sub(target)
      : c.camera.position.clone().sub(target);
    dir.y = Math.max(dir.y, dir.length() * 0.35);
    dir.normalize();
    c.anim = {
      from: c.camera.position.clone(), to: target.clone().add(dir.multiplyScalar(ext * 3.5)),
      tFrom: c.controls.target.clone(), tTo: target, t0: performance.now(),
    };
  }, [focusId, boxes, poses]);

  return (
    <div className="mapview" style={{ height }}>
      <div ref={host} className="mapview-canvas" />
      <div className="mapview-toggles">
        <label><input type="checkbox" checked={showPath} onChange={(e) => setShowPath(e.target.checked)} /> flight path</label>
        <label><input type="checkbox" checked={showPoints} onChange={(e) => setShowPoints(e.target.checked)} /> sparse points</label>
      </div>
      {!mesh && <div className="mapview-empty">No mesh yet</div>}
    </div>
  );
}
