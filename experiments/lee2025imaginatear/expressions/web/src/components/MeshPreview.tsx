// Small turntable preview of a Mesh. Uses one shared offscreen renderer → <img> to avoid
// exhausting WebGL contexts in galleries.
import { useEffect, useState } from "react";
import * as THREE from "three";
import type { Mesh } from "../../../shared/types";
import { buildMesh, disposeObject } from "../meshRender";

let shared: THREE.WebGLRenderer | null = null;
const cache = new Map<string, string>();

function snapshot(mesh: Mesh, size: number): string {
  const key = `${mesh.id}:${size}:${mesh.parts.length}`;
  const hit = cache.get(key);
  if (hit) return hit;
  if (!shared) {
    shared = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  }
  shared.setSize(size, size);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight("#ffffff", "#666666", 1.6));
  const d = new THREE.DirectionalLight("#ffffff", 1.6);
  d.position.set(3, 5, 4);
  scene.add(d);
  const o = buildMesh(mesh);
  scene.add(o);
  const h = mesh.max[1] - mesh.min[1];
  const r = Math.max(h, mesh.max[0] - mesh.min[0], mesh.max[2] - mesh.min[2]);
  const cam = new THREE.PerspectiveCamera(35, 1, 0.01, 100);
  cam.position.set(r * 1.3, h * 0.5 + r * 0.9, r * 1.9);
  cam.lookAt(0, h * 0.45, 0);
  shared.setClearColor(0x000000, 0);
  shared.render(scene, cam);
  const url = shared.domElement.toDataURL("image/png");
  disposeObject(o);
  cache.set(key, url);
  return url;
}

export function MeshPreview({ mesh, size = 120 }: { mesh: Mesh; size?: number }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => setUrl(snapshot(mesh, size)), [mesh, size]);
  return url ? <img className="mesh-preview" src={url} width={size} height={size} alt={mesh.name} /> : <div style={{ width: size, height: size }} />;
}
