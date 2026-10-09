// Process 1 UI: capture rgb_frames_1 + depth_maps_1 + camera_poses_1 on the simulated device,
// run the reconstruction pipeline, and inspect every intermediate representation.
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { CaptureFrame, Mask2D, PointCloud, ProgressEvent, SceneGraph } from "../../../shared/types";
import { api } from "../api";
import type { ScanArtifacts } from "../scanTypes";
import { base64ToF32, CAP_H, CAP_W, captureFrame, scanPath } from "../capture";
import { buildWorld } from "../world";
import { cloudPoints, PALETTE, type CloudColoring } from "../arViewport";
import { disposeObject } from "../meshRender";
import { SceneGraphView } from "./SceneGraphView";

const STEPS = ["model_1 modify", "model_2 extract", "tool_1 compose", "model_3 extract", "tool_2 select", "tool_3 extract", "model_4 assign", "tool_4 compose", "tool_5 cluster", "tool_6 extract"];
const STEP_TEXT: Record<string, string> = {
  "model_1 modify": "Enhance camera frames",
  "model_2 extract": "Infer monocular depth",
  "tool_1 compose": "Fuse depth → point cloud",
  "model_3 extract": "Segment object masks",
  "tool_2 select": "Filter masks",
  "tool_3 extract": "Crop objects + context",
  "model_4 assign": "Label objects",
  "tool_4 compose": "Project labels into cloud",
  "tool_5 cluster": "Cluster 3D instances",
  "tool_6 extract": "Build scene graph",
};

function depthToUrl(d: Float32Array, w: number, h: number, maxZ = 15): string {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const img = new ImageData(w, h);
  for (let i = 0; i < d.length; i++) {
    const z = d[i];
    if (!(z > 0)) { img.data[i * 4 + 3] = 255; continue; }
    const t = Math.min(1, z / maxZ);
    const col = new THREE.Color().setHSL(0.7 * t, 0.9, 0.5);
    img.data[i * 4] = col.r * 255; img.data[i * 4 + 1] = col.g * 255; img.data[i * 4 + 2] = col.b * 255; img.data[i * 4 + 3] = 255;
  }
  c.getContext("2d")!.putImageData(img, 0, 0);
  return c.toDataURL();
}
function gridToF32(grid: number[][], w: number, h: number): Float32Array {
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[y * w + x] = grid[Math.floor((y / h) * grid.length)][Math.floor((x / w) * grid[0].length)];
  return out;
}

function MaskOverlay({ src, masks }: { src: string; masks: Mask2D[] }) {
  const labels = [...new Set(masks.map((m) => m.label ?? "?"))];
  return (
    <div className="mask-overlay">
      <img src={src} width={CAP_W} height={CAP_H} />
      <svg viewBox="0 0 1 1" preserveAspectRatio="none" width={CAP_W} height={CAP_H}>
        {masks.map((m) => (
          <polygon key={m.id} points={m.polygon.map((p) => p.join(",")).join(" ")} fill={PALETTE[labels.indexOf(m.label ?? "?") % PALETTE.length]} fillOpacity={0.35} stroke="#fff" strokeWidth={0.003} />
        ))}
      </svg>
      {masks.map((m) => (
        <span key={m.id} className="mask-label" style={{ left: `${m.bbox[0] * 100}%`, top: `${m.bbox[1] * 100}%` }}>{m.label}</span>
      ))}
    </div>
  );
}

function CloudViewer({ cloud }: { cloud: PointCloud }) {
  const host = useRef<HTMLDivElement>(null);
  const [coloring, setColoring] = useState<Exclude<CloudColoring, "off">>("label");
  useEffect(() => {
    const el = host.current!;
    const r = new THREE.WebGLRenderer({ antialias: true });
    r.setSize(el.clientWidth, 360);
    el.appendChild(r.domElement);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#10141c");
    const pts = cloudPoints(cloud, coloring, 0.05);
    scene.add(pts);
    const cam = new THREE.PerspectiveCamera(50, el.clientWidth / 360, 0.1, 300);
    cam.position.set(9, 10, 12);
    const ctl = new OrbitControls(cam, r.domElement);
    let raf = 0;
    const loop = () => { ctl.update(); r.render(scene, cam); raf = requestAnimationFrame(loop); };
    loop();
    return () => { cancelAnimationFrame(raf); ctl.dispose(); disposeObject(pts); r.dispose(); r.domElement.remove(); };
  }, [cloud, coloring]);
  const labelled = cloud.labels?.filter((l) => l >= 0).length ?? 0;
  return (
    <div>
      <div className="row">
        <b>point_cloud</b> <span className="muted">{cloud.positions.length / 3} points · {labelled} labelled</span>
        <span className="grow" />
        {(["rgb", "label", "instance"] as const).map((c) => (
          <button key={c} className={coloring === c ? "sel" : ""} onClick={() => setColoring(c)}>{c}</button>
        ))}
      </div>
      <div ref={host} className="cloud-viewer" />
      {coloring === "label" && cloud.labelNames && (
        <div className="legend">{cloud.labelNames.map((l, i) => <span key={l}><i style={{ background: PALETTE[i % PALETTE.length] }} />{l}</span>)}</div>
      )}
    </div>
  );
}

export function ScanView(props: { graph: SceneGraph | null; onDone: () => void }) {
  const [captured, setCaptured] = useState<CaptureFrame[] | null>(null);
  const [events, setEvents] = useState<Record<string, ProgressEvent>>({});
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scan, setScan] = useState<ScanArtifacts | null>(null);
  const [frameIdx, setFrameIdx] = useState(0);

  useEffect(() => { api.scan().then(setScan).catch(() => {}); }, []);

  const capture = () => {
    const world = buildWorld();
    setCaptured(scanPath(8).map((cam, i) => captureFrame(world, cam, i)));
    setEvents({});
  };
  const reconstruct = async () => {
    if (!captured) return;
    setRunning(true);
    setError(null);
    setEvents({});
    try {
      await api.process1(captured, (e) => {
        if (e.status === "error") setError(`${e.step}: ${e.detail}`);
        setEvents((prev) => ({ ...prev, [e.step]: e }));
      });
      const s = await api.scan();
      setScan(s);
      props.onDone();
    } catch (e) {
      setError(String(e));
    } finally {
      setRunning(false);
    }
  };

  const f = scan?.frames[frameIdx];
  const urls = useMemo(() => {
    if (!f) return null;
    return {
      raw: `data:image/png;base64,${f.rgbRaw}`,
      enh: `data:image/png;base64,${f.rgbEnhanced}`,
      sensor: depthToUrl(base64ToF32(f.sensorDepth), CAP_W, CAP_H),
      inferred: depthToUrl(gridToF32(f.inferredDepth, CAP_W, CAP_H), CAP_W, CAP_H),
      completed: depthToUrl(base64ToF32(f.completedDepth), CAP_W, CAP_H),
    };
  }, [f]);

  return (
    <div className="scan-view">
      <section className="card">
        <h2>Process 1 · Scan the place</h2>
        <p className="muted">
          The simulated AR device walks a circle around the plaza and records 8 frames: under-exposed, noisy RGB (rgb_frames_1),
          short-range LiDAR depth with holes (depth_maps_1) and tracked camera poses (camera_poses_1). The pipeline then
          enhances, completes depth, segments, labels and clusters objects into a scene graph.
        </p>
        <div className="row">
          <button onClick={capture} disabled={running}>1. Capture 8 frames</button>
          <button className="primary" onClick={reconstruct} disabled={!captured || running}>{running ? "Reconstructing…" : "2. Reconstruct scene graph"}</button>
          {scan && <span className="muted">Last scan: {new Date(scan.createdAt).toLocaleString()}</span>}
        </div>
        {captured && (
          <div className="thumbs">
            {captured.map((c) => <img key={c.index} src={`data:image/png;base64,${c.rgbPng}`} width={120} title={`frame ${c.index}`} />)}
          </div>
        )}
        {(running || Object.keys(events).length > 0) && (
          <ol className="steps">
            {STEPS.map((s) => {
              const e = events[s];
              return (
                <li key={s} className={e?.status ?? "pending"}>
                  <code>{s}</code> {STEP_TEXT[s]} {e?.status === "start" && <span className="spinner" />}
                  {e?.detail && <span className="muted"> — {e.detail}</span>}
                </li>
              );
            })}
          </ol>
        )}
        {error && <div className="err">{error}</div>}
      </section>

      {scan && f && urls && (
        <>
          <section className="card">
            <div className="row">
              <h3>Frames</h3>
              {scan.frames.map((_, i) => <button key={i} className={i === frameIdx ? "sel" : ""} onClick={() => setFrameIdx(i)}>{i}</button>)}
            </div>
            <div className="frame-grid">
              <figure><img src={urls.raw} /><figcaption>rgb_frames_1 (raw)</figcaption></figure>
              <figure><img src={urls.enh} /><figcaption>rgb_frames_2 — model_1: exposure ×{f.enhancement.exposure.toFixed(2)}, γ {f.enhancement.gamma.toFixed(2)}, contrast {f.enhancement.contrast.toFixed(2)}, denoise {f.enhancement.denoise.toFixed(2)}</figcaption></figure>
              <figure><img src={urls.sensor} /><figcaption>depth_maps_1 (sensor, black = missing)</figcaption></figure>
              <figure><img src={urls.inferred} /><figcaption>inferred_depth_1 (model_2, 16×12)</figcaption></figure>
              <figure><img src={urls.completed} /><figcaption>depth_maps_2 — tool_1 filled {f.fill.filled} px, scale {f.fill.scale.toFixed(2)}</figcaption></figure>
              <figure><MaskOverlay src={urls.enh} masks={scan.masks.filter((m) => m.frame === frameIdx)} /><figcaption>masks_2 + semantic_labels_1 ({scan.masks.length} of {scan.rawMaskCount} kept overall)</figcaption></figure>
            </div>
          </section>
          <section className="card">
            <h3>object_crops_1 · context_crops_1 → semantic_labels_1</h3>
            <div className="crops">
              {scan.crops.map((c) => (
                <div key={c.id} className="crop">
                  <img src={`data:image/png;base64,${c.objectCrop}`} height={64} />
                  <img src={`data:image/png;base64,${c.contextCrop}`} height={64} />
                  <div>{scan.masks.find((m) => m.id === c.id)?.label ?? "?"}</div>
                </div>
              ))}
            </div>
          </section>
          <section className="card two">
            <CloudViewer cloud={scan.pointCloud} />
            <div>
              <h3>scene_graph_{props.graph?.version ?? 1}</h3>
              {props.graph && <SceneGraphView graph={props.graph} />}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
