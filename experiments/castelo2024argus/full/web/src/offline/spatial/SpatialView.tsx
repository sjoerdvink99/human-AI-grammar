/**
 * Process 6 — spatial_view_1: 3D reconstruction with gaze, object positions and gaze heatmap.
 * Clicking a gaze point ([human select] gaze_point_1) retrieves frame_2 + frame_predictions_1.
 */
import * as d3 from "d3";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { Session } from "../../../../shared/types.ts";
import { ConfBar, FrameOverlay, fmtT, gazePixel, labelColor } from "../../common.tsx";
import { frameAt, frameUrl } from "../sessionUtils.ts";
import { composeSpatial, matchGazePoint, type GazePoint } from "./spatialCompose.ts";

interface Layers {
  cloud: boolean;
  heatmap: boolean;
  gaze: boolean;
  objects: boolean;
}

export function SpatialView({ session, timestamp, setTimestamp }: { session: Session; timestamp: number; setTimestamp: (t: number) => void }) {
  const data = useMemo(() => composeSpatial(session), [session]);
  const mount = useRef<HTMLDivElement>(null);
  const [layers, setLayers] = useState<Layers>({ cloud: true, heatmap: true, gaze: true, objects: true });
  const [picked, setPicked] = useState<GazePoint | null>(null);
  const three = useRef<{
    cloud: THREE.Points;
    gaze: THREE.Points;
    objects: THREE.Group;
    head: THREE.Mesh;
    pick: THREE.Mesh;
    setColors: (heat: boolean) => void;
  } | null>(null);

  // [tool translate]: build the three.js scene once per session
  useEffect(() => {
    const el = mount.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.setSize(el.clientWidth, el.clientHeight);
    renderer.setClearColor("#14181d");
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(50, el.clientWidth / el.clientHeight, 0.01, 50);
    camera.position.set(0.9, 2.4, 1.3);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0.1, 0.9, -0.7);
    controls.update();
    scene.add(new THREE.AmbientLight(0xffffff, 1.2));
    const grid = new THREE.GridHelper(6, 30, 0x333a44, 0x232830);
    scene.add(grid);

    // world_cloud_1 (+ gaze_heatmap_1 as colour)
    const cg = new THREE.BufferGeometry();
    cg.setAttribute("position", new THREE.Float32BufferAttribute(data.worldCloud.flatMap((c) => c.p), 3));
    const base = data.worldCloud.map((c) => new THREE.Color(c.color));
    const heatCols = data.worldCloud.map((c, i) => (c.heat > 0.04 ? new THREE.Color(d3.interpolateInferno(0.25 + 0.75 * c.heat)) : base[i].clone().multiplyScalar(0.45)));
    const colAttr = new THREE.Float32BufferAttribute(new Float32Array(data.worldCloud.length * 3), 3);
    cg.setAttribute("color", colAttr);
    const setColors = (heat: boolean) => {
      (heat ? heatCols : base).forEach((c, i) => colAttr.setXYZ(i, c.r, c.g, c.b));
      colAttr.needsUpdate = true;
    };
    setColors(true);
    const cloud = new THREE.Points(cg, new THREE.PointsMaterial({ size: 0.028, vertexColors: true }));
    scene.add(cloud);

    // gaze_points_1, coloured by time
    const tEnd = session.samples[session.samples.length - 1]?.t || 1;
    const gg = new THREE.BufferGeometry();
    gg.setAttribute("position", new THREE.Float32BufferAttribute(data.gazePoints.flatMap((g) => g.p), 3));
    gg.setAttribute("color", new THREE.Float32BufferAttribute(data.gazePoints.flatMap((g) => new THREE.Color(d3.interpolateCool(g.t / tEnd)).toArray()), 3));
    const gaze = new THREE.Points(gg, new THREE.PointsMaterial({ size: 0.022, vertexColors: true, depthTest: false, transparent: true, opacity: 0.9 }));
    gaze.renderOrder = 2;
    scene.add(gaze);

    // object_positions_1
    const objects = new THREE.Group();
    const sphere = new THREE.SphereGeometry(1, 12, 8);
    for (const o of data.objectPositions) {
      const m = new THREE.Mesh(sphere, new THREE.MeshBasicMaterial({ color: labelColor(o.label, session.task.objects), transparent: true, opacity: 0.35 + 0.5 * o.confidence }));
      m.scale.setScalar(0.012 + 0.018 * o.confidence);
      m.position.set(...o.p);
      objects.add(m);
    }
    scene.add(objects);

    // markers: performer head at the current timestamp, and the picked gaze point
    const head = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.12, 12), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    scene.add(head);
    const pick = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.007, 8, 24), new THREE.MeshBasicMaterial({ color: 0x00e5ff, depthTest: false }));
    pick.renderOrder = 3;
    pick.visible = false;
    scene.add(pick);

    three.current = { cloud, gaze, objects, head, pick, setColors };

    // [human select] on gaze points
    const ray = new THREE.Raycaster();
    ray.params.Points = { threshold: 0.025 };
    let down = { x: 0, y: 0 };
    const onDown = (e: PointerEvent) => (down = { x: e.clientX, y: e.clientY });
    const onUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4 || !gaze.visible) return;
      const r = renderer.domElement.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
      const hit = ray.intersectObject(gaze)[0];
      if (hit?.index !== undefined) setPicked(data.gazePoints[hit.index]);
    };
    renderer.domElement.addEventListener("pointerdown", onDown);
    renderer.domElement.addEventListener("pointerup", onUp);

    let raf = 0;
    const loop = () => {
      pick.lookAt(camera.position);
      renderer.render(scene, camera);
      raf = requestAnimationFrame(loop);
    };
    loop();
    const ro = new ResizeObserver(() => {
      renderer.setSize(el.clientWidth, el.clientHeight);
      camera.aspect = el.clientWidth / el.clientHeight;
      camera.updateProjectionMatrix();
    });
    ro.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      renderer.dispose();
      el.removeChild(renderer.domElement);
      three.current = null;
    };
  }, [data, session]);

  useEffect(() => {
    const t = three.current;
    if (!t) return;
    t.cloud.visible = layers.cloud;
    t.gaze.visible = layers.gaze;
    t.objects.visible = layers.objects;
    t.setColors(layers.heatmap);
  }, [layers]);

  // keep the head marker linked to the shared timestamp
  useEffect(() => {
    const t = three.current;
    const s = frameAt(session, timestamp);
    if (!t || !s) return;
    t.head.position.set(...s.head.position);
    const dir = new THREE.Vector3(...s.gaze.direction);
    t.head.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir.normalize());
  }, [session, timestamp]);

  useEffect(() => {
    const t = three.current;
    if (!t) return;
    t.pick.visible = !!picked;
    if (picked) t.pick.position.set(...picked.p);
  }, [picked]);

  const match = picked ? matchGazePoint(session, picked) : null;

  return (
    <section className="panel spatial">
      <h3>Spatial view</h3>
      <div className="layer-toggles">
        {(Object.keys(layers) as (keyof Layers)[]).map((k) => (
          <label key={k}>
            <input type="checkbox" checked={layers[k]} onChange={(e) => setLayers((l) => ({ ...l, [k]: e.target.checked }))} />
            {{ cloud: "Point cloud", heatmap: "Gaze heatmap", gaze: "Gaze points", objects: "Object positions" }[k]}
          </label>
        ))}
      </div>
      <div className="three-mount" ref={mount} />
      <div className="legend">
        <span>
          gaze time: <i className="grad cool" /> start → end
        </span>
        <span>
          heat: <i className="grad inferno" /> low → high
        </span>
        <span>white cone: performer at {fmtT(timestamp)}</span>
        <span className="muted">drag to orbit · scroll to zoom · click a gaze point</span>
      </div>
      <div className="legend">
        {session.task.objects.map((o) => (
          <span key={o}>
            <i className="swatch" style={{ background: labelColor(o, session.task.objects) }} /> {o}
          </span>
        ))}
      </div>
      {match?.frame && picked ? (
        <div className="gaze-match">
          <div className="frame small">
            <img src={frameUrl(session.meta.id, match.frame.frameId)} alt="matched frame" />
            <FrameOverlay objects={match.predictions?.objects ?? []} gaze={gazePixel(match.frame)} objectOrder={session.task.objects} />
          </div>
          <div>
            <h4>Gaze point at {fmtT(picked.t)}</h4>
            <p className="muted">
              ({picked.p.map((v) => v.toFixed(2)).join(", ")}) m
            </p>
            {match.predictions ? (
              <>
                <p>
                  Step {match.predictions.taskState.step + 1}: {session.task.steps[match.predictions.taskState.step] ?? "not started"}
                </p>
                {match.predictions.taskState.error.detected && <div className="error-banner">⚠ {match.predictions.taskState.error.message}</div>}
                <ul className="bars">
                  {match.predictions.actions.slice(0, 2).map((a, i) => (
                    <li key={i}>
                      <span className="lbl">{a.action}</span>
                      <ConfBar value={a.confidence} color="#f28e2b" />
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="muted">no model output yet at this time</p>
            )}
            <button onClick={() => setTimestamp(picked.t)}>Show this moment in the temporal view</button>
          </div>
        </div>
      ) : (
        <p className="muted hint">Click a gaze point in the 3D view to see the frame and model outputs from that moment.</p>
      )}
    </section>
  );
}
