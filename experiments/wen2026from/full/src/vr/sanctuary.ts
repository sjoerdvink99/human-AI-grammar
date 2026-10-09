// tool_1 = VR engine (three.js + WebXR). Implements the three tool_1 steps of process 1.
import * as THREE from "three";
import { VRButton } from "three/examples/jsm/webxr/VRButton.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { getCompanion, type Companion } from "../../shared/companions.ts";
import type { SceneSpec } from "../../shared/types.ts";
import { buildAvatar, type Avatar } from "./avatar.ts";

let sharedRenderer: THREE.WebGLRenderer | undefined;
let sharedListener: THREE.AudioListener | undefined;

export function engine() {
  if (!sharedRenderer) {
    sharedRenderer = new THREE.WebGLRenderer({ antialias: true });
    sharedRenderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    sharedRenderer.outputColorSpace = THREE.SRGBColorSpace;
    sharedRenderer.xr.enabled = true;
    sharedRenderer.xr.setReferenceSpaceType("local-floor");
  }
  if (!sharedListener) sharedListener = new THREE.AudioListener();
  return { renderer: sharedRenderer, listener: sharedListener };
}

// P1.12 [tool_1 translate]  skybox_hdr (equirectangular SVG) -> skybox_cubemap
export async function translateSkyboxToCubemap(skybox_hdr: string): Promise<THREE.WebGLCubeRenderTarget> {
  const { renderer } = engine();
  const blobUrl = URL.createObjectURL(new Blob([skybox_hdr], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    img.decoding = "async";
    await new Promise<void>((res, rej) => {
      img.onload = () => res();
      img.onerror = () => rej(new Error("The generated panorama could not be rasterised"));
      img.src = blobUrl;
    });
    const canvas = document.createElement("canvas");
    canvas.width = 4096;
    canvas.height = 2048;
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.mapping = THREE.EquirectangularReflectionMapping;
    const cube = new THREE.WebGLCubeRenderTarget(1024, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    cube.texture.colorSpace = THREE.SRGBColorSpace;
    cube.fromEquirectangularTexture(renderer, tex);
    tex.dispose();
    return cube;
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}

/** Read the six cubemap faces back into small canvases for the pipeline preview. */
export function cubemapFaceCanvases(cube: THREE.WebGLCubeRenderTarget, size = 96): HTMLCanvasElement[] {
  const { renderer } = engine();
  const n = cube.width;
  const pixels = new Uint8Array(n * n * 4);
  const out: HTMLCanvasElement[] = [];
  const full = document.createElement("canvas");
  full.width = full.height = n;
  const fctx = full.getContext("2d")!;
  for (let face = 0; face < 6; face++) {
    renderer.readRenderTargetPixels(cube, 0, 0, n, n, pixels, face);
    const data = new ImageData(new Uint8ClampedArray(pixels), n, n);
    fctx.putImageData(data, 0, 0);
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const ctx = c.getContext("2d")!;
    ctx.drawImage(full, 0, 0, size, size);
    out.push(c);
  }
  return out;
}

// P1.14 [tool_1 translate]  soundscape (WAV clip) -> soundwave (decoded scene audio asset)
export async function translateSoundscapeToSoundwave(url: string): Promise<AudioBuffer> {
  const { listener } = engine();
  const res = await fetch(url);
  if (!res.ok) throw new Error("Soundscape clip could not be downloaded");
  return listener.context.decodeAudioData(await res.arrayBuffer());
}

export interface VRSanctuary {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  companion: Companion;
  avatar: Avatar;
  scene_spec: SceneSpec;
  ambient: THREE.Audio;
  captions: { show(text: string, who: string): void };
  mount(container: HTMLElement, vrButtonHost: HTMLElement): void;
  unmount(): void;
  onTrigger(start: () => void, end: () => void): () => void;
}

function captionPanel() {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 256;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1.2, 0.3),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }),
  );
  mesh.visible = false;
  return {
    mesh,
    show(text: string, who: string) {
      const ctx = canvas.getContext("2d")!;
      ctx.clearRect(0, 0, 1024, 256);
      ctx.fillStyle = "rgba(20,24,32,0.72)";
      ctx.beginPath();
      ctx.roundRect(0, 0, 1024, 256, 36);
      ctx.fill();
      ctx.fillStyle = "#ffd9a8";
      ctx.font = "600 34px system-ui, sans-serif";
      ctx.fillText(who, 40, 58);
      ctx.fillStyle = "#fff";
      ctx.font = "32px system-ui, sans-serif";
      const words = text.split(/\s+/);
      let line = "", y = 108;
      for (const w of words) {
        if (ctx.measureText(line + w).width > 940) {
          ctx.fillText(line, 40, y);
          line = "";
          y += 42;
          if (y > 236) break;
        }
        line += w + " ";
      }
      if (y <= 236) ctx.fillText(line, 40, y);
      tex.needsUpdate = true;
      mesh.visible = !!text;
    },
  };
}

// P1.15 [tool_1 compose]  skybox_cubemap + soundwave + companion_choice -> vr_sanctuary
export function composeSanctuary(i: {
  skybox_cubemap: THREE.WebGLCubeRenderTarget;
  soundwave: AudioBuffer;
  companion_id: string;
  scene_spec: SceneSpec;
}): VRSanctuary {
  const { renderer, listener } = engine();
  const companion = getCompanion(i.companion_id);
  if (!companion) throw new Error("Unknown companion");

  const scene = new THREE.Scene();
  scene.background = i.skybox_cubemap.texture;
  scene.environment = i.skybox_cubemap.texture;
  scene.environmentIntensity = 0.6;
  // Equirectangular convention: the panorama's centre column (x = 50%) faces the user, behind the companion.
  scene.backgroundRotation.y = Math.PI / 2;
  scene.environmentRotation.y = Math.PI / 2;
  const palette = i.scene_spec.environment.colour_palette ?? [];
  const sky = new THREE.Color(palette[0] || "#bcd4ff");
  const ground = new THREE.Color(palette[palette.length - 1] || "#6b5a45");
  scene.add(new THREE.HemisphereLight(sky, ground, 1.4));
  const sun = new THREE.DirectionalLight(0xfff2e0, 1.4);
  sun.position.set(2, 4, 3);
  scene.add(sun);

  const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 200);
  camera.position.set(0, 1.6, 0);
  camera.add(listener);
  scene.add(camera);

  const avatar = buildAvatar(companion);
  avatar.group.position.set(0, 0, -1.5);
  scene.add(avatar.group);

  const captions = captionPanel();
  captions.mesh.position.set(0, 2.05, -1.45);
  scene.add(captions.mesh);

  const ambient = new THREE.Audio(listener);
  ambient.setBuffer(i.soundwave);
  ambient.setLoop(true);
  ambient.setVolume(0.55);

  let controls: OrbitControls | undefined;
  let vrButton: HTMLElement | undefined;
  let resize: (() => void) | undefined;
  const controllers = [renderer.xr.getController(0), renderer.xr.getController(1)];
  controllers.forEach((c) => scene.add(c));
  const clock = new THREE.Clock();
  const head = new THREE.Vector3();

  return {
    scene, camera, companion, avatar, scene_spec: i.scene_spec, ambient, captions,
    mount(container, vrButtonHost) {
      container.appendChild(renderer.domElement);
      resize = () => {
        const w = container.clientWidth, h = container.clientHeight;
        renderer.setSize(w, h);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
      };
      resize();
      window.addEventListener("resize", resize);
      // Desktop look-around: orbit around a target just in front of the eye.
      controls = new OrbitControls(camera, renderer.domElement);
      controls.target.set(0, 1.6, -0.01);
      controls.enableZoom = false;
      controls.enablePan = false;
      controls.rotateSpeed = -0.35;
      controls.update();
      vrButton = VRButton.createButton(renderer);
      vrButtonHost.appendChild(vrButton);
      if (listener.context.state === "suspended") listener.context.resume();
      ambient.play();
      renderer.setAnimationLoop(() => {
        const t = clock.getElapsedTime();
        camera.getWorldPosition(head);
        if (renderer.xr.isPresenting) {
          const xrCam = renderer.xr.getCamera();
          xrCam.getWorldPosition(head);
        }
        avatar.update(t, head);
        captions.mesh.lookAt(head);
        renderer.render(scene, camera);
      });
    },
    unmount() {
      renderer.setAnimationLoop(null);
      renderer.xr.getSession()?.end();
      if (ambient.isPlaying) ambient.stop();
      controls?.dispose();
      vrButton?.remove();
      if (resize) window.removeEventListener("resize", resize);
      renderer.domElement.remove();
    },
    onTrigger(start, end) {
      controllers.forEach((c) => {
        c.addEventListener("selectstart", start);
        c.addEventListener("selectend", end);
      });
      return () => controllers.forEach((c) => {
        c.removeEventListener("selectstart", start);
        c.removeEventListener("selectend", end);
      });
    },
  };
}
