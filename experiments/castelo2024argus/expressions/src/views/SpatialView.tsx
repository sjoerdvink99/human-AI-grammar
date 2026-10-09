// Process 6: session -> [tool compose] world_cloud + gaze_points* + object_positions* + gaze_heatmap
//            -> [tool translate] spatial_view -> [human select] gaze_point -> [tool match] frame + frame_predictions
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { api, fmtTime } from "../api.ts";
import { FrameOverlay } from "../components/FrameOverlay.tsx";
import { ActionsPanel, TaskStatePanel } from "../components/PredictionPanels.tsx";
import { labelColor } from "../../shared/tools.ts";
import type { MatchedFrame, SpatialData } from "../../shared/types.ts";
import type { LoadedSession, Playback } from "./SessionView.tsx";

type Layer = "cloud" | "gaze" | "objects" | "heatmap";

export function SpatialView({ data, pb, onShowInTimeline }: { data: LoadedSession; pb: Playback; onShowInTimeline: (t: number) => void }) {
  const mount = useRef<HTMLDivElement>(null);
  const [spatial, setSpatial] = useState<SpatialData | null>(null);
  const [layers, setLayers] = useState<Record<Layer, boolean>>({ cloud: true, gaze: true, objects: true, heatmap: true });
  const [selected, setSelected] = useState<{ index: number; match: MatchedFrame } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const groups = useRef<Partial<Record<Layer, THREE.Object3D>>>({});
  const marker = useRef<THREE.Mesh | null>(null);
  const cursor = useRef<THREE.Mesh | null>(null);
  const id = data.session.id;

  useEffect(() => {
    api<SpatialData>(`/api/sessions/${id}/spatial`).then(setSpatial).catch((e) => setError(e.message));
  }, [id]);

  // [tool match]
  const selectGaze = (index: number) => {
    if (!spatial) return;
    api<MatchedFrame>(`/api/sessions/${id}/match?t=${spatial.gazePoints[index].t}`).then((match) => setSelected({ index, match }));
  };
  const selectRef = useRef(selectGaze);
  selectRef.current = selectGaze;

  // [tool translate]: build the three.js scene
  useEffect(() => {
    if (!spatial || !mount.current) return;
    const el = mount.current;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#12161b");
    const camera = new THREE.PerspectiveCamera(50, el.clientWidth / el.clientHeight, 0.01, 50);
    camera.position.set(0.55, 1.55, -0.15);
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.setSize(el.clientWidth, el.clientHeight);
    el.appendChild(renderer.domElement);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0.85, 0.6);
    controls.update();
    scene.add(new THREE.AmbientLight(0xffffff, 1.2));
    scene.add(new THREE.GridHelper(4, 40, 0x2c333b, 0x1d232a));

    // world_cloud
    const cloudGeo = new THREE.BufferGeometry();
    cloudGeo.setAttribute("position", new THREE.Float32BufferAttribute(spatial.worldCloud.positions, 3));
    cloudGeo.setAttribute("color", new THREE.Float32BufferAttribute(spatial.worldCloud.colors, 3));
    const cloud = new THREE.Points(cloudGeo, new THREE.PointsMaterial({ size: 0.014, vertexColors: true }));
    scene.add(cloud);

    // gaze_points*: coloured by time, joined by a faint scan path
    const gazeGroup = new THREE.Group();
    const gp = spatial.gazePoints;
    const gazeGeo = new THREE.BufferGeometry();
    gazeGeo.setAttribute("position", new THREE.Float32BufferAttribute(gp.flatMap((g) => [g.p[0], g.p[1] + 0.004, g.p[2]]), 3));
    const tc = new THREE.Color();
    gazeGeo.setAttribute("color", new THREE.Float32BufferAttribute(gp.flatMap((_, i) => tc.setHSL(0.5 + 0.35 * (i / Math.max(1, gp.length - 1)), 0.9, 0.6).toArray()), 3));
    const gazePts = new THREE.Points(gazeGeo, new THREE.PointsMaterial({ size: 0.022, vertexColors: true }));
    gazeGroup.add(gazePts);
    gazeGroup.add(new THREE.Line(gazeGeo, new THREE.LineBasicMaterial({ color: 0x00e5ff, transparent: true, opacity: 0.18 })));
    scene.add(gazeGroup);

    // object_positions*: individual estimates + labelled centroid per label
    const objGroup = new THREE.Group();
    const byLabel = new Map<string, { p: number[]; n: number }>();
    for (const o of spatial.objectPositions) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.008), new THREE.MeshBasicMaterial({ color: labelColor(o.label), transparent: true, opacity: 0.35 }));
      m.position.set(...o.p);
      objGroup.add(m);
      const acc = byLabel.get(o.label) ?? { p: [0, 0, 0], n: 0 };
      acc.p = acc.p.map((v, k) => v + o.p[k]);
      acc.n++;
      byLabel.set(o.label, acc);
    }
    for (const [label, acc] of byLabel) {
      const c = acc.p.map((v) => v / acc.n) as [number, number, number];
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.02), new THREE.MeshBasicMaterial({ color: labelColor(label) }));
      m.position.set(...c);
      objGroup.add(m);
      const sprite = textSprite(label, labelColor(label));
      sprite.position.set(c[0], c[1] + 0.07, c[2]);
      objGroup.add(sprite);
    }
    scene.add(objGroup);

    // gaze_heatmap: translucent cells on the surface, hotter = more gaze
    const heat = spatial.gazeHeatmap;
    const heatMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(heat.cellSize * 0.95, 0.006, heat.cellSize * 0.95), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.75 }), Math.max(1, heat.cells.length));
    const mtx = new THREE.Matrix4();
    heat.cells.forEach((cell, i) => {
      mtx.makeTranslation(cell.p[0], cell.p[1] + 0.002, cell.p[2]);
      heatMesh.setMatrixAt(i, mtx);
      const v = cell.count / heat.max;
      heatMesh.setColorAt(i, new THREE.Color().setHSL(0.66 * (1 - v), 1, 0.5));
    });
    heatMesh.count = heat.cells.length;
    scene.add(heatMesh);

    groups.current = { cloud, gaze: gazeGroup, objects: objGroup, heatmap: heatMesh };

    marker.current = new THREE.Mesh(new THREE.SphereGeometry(0.018), new THREE.MeshBasicMaterial({ color: 0xffd166 }));
    marker.current.visible = false;
    scene.add(marker.current);
    cursor.current = new THREE.Mesh(new THREE.SphereGeometry(0.012), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    scene.add(cursor.current);

    // [human select] gaze_point by clicking
    const ray = new THREE.Raycaster();
    ray.params.Points = { threshold: 0.03 };
    let down = { x: 0, y: 0 };
    const onDown = (e: PointerEvent) => (down = { x: e.clientX, y: e.clientY });
    const onUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4 || !gazeGroup.visible) return;
      const r = renderer.domElement.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
      const hit = ray.intersectObject(gazePts)[0];
      if (hit?.index != null) selectRef.current(hit.index);
    };
    renderer.domElement.addEventListener("pointerdown", onDown);
    renderer.domElement.addEventListener("pointerup", onUp);

    let raf = 0;
    const loop = () => {
      controls.update();
      renderer.render(scene, camera);
      raf = requestAnimationFrame(loop);
    };
    loop();
    const onResize = () => {
      camera.aspect = el.clientWidth / el.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(el.clientWidth, el.clientHeight);
    };
    window.addEventListener("resize", onResize);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
      renderer.dispose();
      el.removeChild(renderer.domElement);
    };
  }, [spatial]);

  useEffect(() => {
    for (const [k, obj] of Object.entries(groups.current)) if (obj) obj.visible = layers[k as Layer];
  }, [layers, spatial]);

  useEffect(() => {
    if (!marker.current || !spatial || !selected) return;
    marker.current.visible = true;
    marker.current.position.set(...spatial.gazePoints[selected.index].p);
  }, [selected, spatial]);

  // the shared playhead is shown as a white cursor on the gaze path
  useEffect(() => {
    if (!cursor.current || !spatial?.gazePoints.length) return;
    const i = Math.min(spatial.gazePoints.length - 1, Math.round(pb.t * data.video.fps));
    cursor.current.position.set(...spatial.gazePoints[i].p);
  }, [pb.t, spatial, data.video.fps]);

  const labels = spatial ? [...new Set(spatial.objectPositions.map((o) => o.label))].sort() : [];
  const m = selected?.match;

  return (
    <div className="spatial">
      <section className="spatial-main">
        <div className="toolbar">
          {(["cloud", "gaze", "objects", "heatmap"] as Layer[]).map((l) => (
            <label key={l} className="switch">
              <input type="checkbox" checked={layers[l]} onChange={(e) => setLayers({ ...layers, [l]: e.target.checked })} />
              {{ cloud: "World point cloud", gaze: "Gaze points", objects: "Object positions", heatmap: "Gaze heatmap" }[l]}
            </label>
          ))}
          <span className="muted small">drag to orbit · scroll to zoom · click a gaze point</span>
        </div>
        {error && <div className="banner error">{error}</div>}
        {!spatial && !error && <div className="loading">Composing 3D data…</div>}
        <div ref={mount} className="three" />
        {labels.length > 0 && (
          <div className="legend">
            {labels.map((l) => <span key={l}><span className="swatch" style={{ background: labelColor(l) }} />{l}</span>)}
            <span><span className="swatch heat" />gaze density</span>
          </div>
        )}
      </section>
      <aside className="spatial-side">
        <h3>Matched frame</h3>
        {!m && <p className="muted">Click a gaze point in the 3D view to see what the wearer saw and what the models predicted at that moment.</p>}
        {m && (
          <>
            <FrameOverlay src={m.frameUrl} objects={m.predictions?.objects} gaze={m.gaze} caption={`t=${fmtTime(m.t)} · frame ${m.frameIndex}`} />
            <button className="link" onClick={() => onShowInTimeline(m.t)}>Inspect in temporal view →</button>
            <TaskStatePanel task={data.session.taskDescription} state={m.predictions?.taskState ?? null} />
            <ActionsPanel actions={m.predictions?.actions ?? []} />
          </>
        )}
      </aside>
    </div>
  );
}

function textSprite(text: string, color: string) {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 64;
  const g = c.getContext("2d")!;
  g.fillStyle = "rgba(10,12,15,0.75)";
  g.fillRect(0, 8, 256, 48);
  g.font = "bold 30px system-ui";
  g.fillStyle = color;
  g.textAlign = "center";
  g.fillText(text, 128, 43);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false }));
  s.scale.set(0.2, 0.05, 1);
  return s;
}
