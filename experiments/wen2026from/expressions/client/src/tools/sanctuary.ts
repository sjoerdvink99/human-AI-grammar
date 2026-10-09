// [tool_1 compose] skybox_cubemap_1 + soundwave_1 + companion_choice_1 → vr_sanctuary_1
// A WebXR-capable three.js scene: cubemap background, looping ambient audio, animal companion.
import * as THREE from 'three';
import { VRButton } from 'three/examples/jsm/webxr/VRButton.js';
import type { CompanionChoice, SanctuaryInfo } from '../../../shared/types.ts';
import { audioContext, type Soundwave } from './audio.ts';
import { buildCompanion, type CompanionRig } from './companion.ts';
import { FACES } from './cubemapMath.ts';
import type { SkyboxCubemap } from './cubemap.ts';

export interface VrSanctuary {
  info: SanctuaryInfo;
  /** Mount into a container and start rendering + ambient audio (needs a user gesture for audio). */
  enter(container: HTMLElement): void;
  leave(): void;
  setSpeaking(speaking: boolean): void;
  /** Called with true on VR controller trigger press, false on release (push-to-talk). */
  onPushToTalk(cb: (down: boolean) => void): void;
  setVolume(v: number): void;
}

function averageColor(canvas: HTMLCanvasElement): THREE.Color {
  const d = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < d.length; i += 4 * 97) {
    r += d[i]; g += d[i + 1]; b += d[i + 2]; n++;
  }
  return new THREE.Color().setRGB(r / n / 255, g / n / 255, b / n / 255, THREE.SRGBColorSpace);
}

export function composeSanctuary(
  skybox_cubemap: SkyboxCubemap,
  soundwave: Soundwave,
  companion_choice: CompanionChoice,
): VrSanctuary {
  const scene = new THREE.Scene();
  const cube = new THREE.CubeTexture(FACES.map((f) => skybox_cubemap.faces[f]));
  cube.colorSpace = THREE.SRGBColorSpace;
  cube.needsUpdate = true;
  scene.background = cube;

  // Light tinted by the sky above and ground below.
  scene.add(new THREE.HemisphereLight(averageColor(skybox_cubemap.faces.py), averageColor(skybox_cubemap.faces.ny), 2.2));
  const sun = new THREE.DirectionalLight(0xffffff, 1.2);
  sun.position.set(2, 4, 1);
  scene.add(sun);

  const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 100);
  camera.position.set(0, 1.6, 0);

  // Companion sits on a soft shadow disc about a metre in front, slightly to the left.
  const rig: CompanionRig | null = buildCompanion(companion_choice);
  if (rig) {
    rig.group.position.set(-0.45, 0, -1.3);
    rig.group.rotation.y = 0.35; // facing the viewer
    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.4, 24),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.25, depthWrite: false }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.002;
    rig.group.add(shadow);
    scene.add(rig.group);
  }

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType('local-floor');

  // Push-to-talk on either controller's trigger.
  const pttListeners: ((down: boolean) => void)[] = [];
  for (let i = 0; i < 2; i++) {
    const c = renderer.xr.getController(i);
    c.addEventListener('selectstart', () => pttListeners.forEach((l) => l(true)));
    c.addEventListener('selectend', () => pttListeners.forEach((l) => l(false)));
    scene.add(c);
  }

  // Desktop look-around by dragging.
  let yaw = 0, pitch = 0, dragging = false, lx = 0, ly = 0;
  const el = renderer.domElement;
  el.style.touchAction = 'none';
  el.addEventListener('pointerdown', (e) => { dragging = true; lx = e.clientX; ly = e.clientY; el.setPointerCapture(e.pointerId); });
  el.addEventListener('pointerup', () => (dragging = false));
  el.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    yaw += (e.clientX - lx) * 0.004;
    pitch = Math.max(-1.4, Math.min(1.4, pitch + (e.clientY - ly) * 0.004));
    lx = e.clientX; ly = e.clientY;
  });

  const ac = audioContext();
  const gain = ac.createGain();
  gain.gain.value = 0.8;
  gain.connect(ac.destination);
  let source: AudioBufferSourceNode | undefined;
  let speaking = false;
  let volume = 0.8;
  let container: HTMLElement | undefined;
  let vrButton: HTMLElement | undefined;
  const clock = new THREE.Clock();

  const resize = () => {
    if (!container) return;
    const { clientWidth: w, clientHeight: h } = container;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };

  return {
    info: { companion: companion_choice },
    enter(c) {
      container = c;
      c.appendChild(el);
      vrButton = VRButton.createButton(renderer);
      c.appendChild(vrButton);
      window.addEventListener('resize', resize);
      resize();
      void ac.resume();
      source = ac.createBufferSource();
      source.buffer = soundwave.buffer;
      source.loop = true;
      source.connect(gain);
      gain.gain.setValueAtTime(0, ac.currentTime);
      gain.gain.linearRampToValueAtTime(volume, ac.currentTime + 3);
      source.start();
      renderer.setAnimationLoop(() => {
        const t = clock.getElapsedTime();
        if (!renderer.xr.isPresenting) camera.rotation.set(-pitch, -yaw, 0, 'YXZ');
        rig?.animate(t, speaking);
        // duck the ambience a little while the companion speaks
        if (t > 3) gain.gain.setTargetAtTime(speaking ? volume * 0.5 : volume, ac.currentTime, 0.3);
        renderer.render(scene, camera);
      });
    },
    leave() {
      renderer.setAnimationLoop(null);
      source?.stop();
      source = undefined;
      window.removeEventListener('resize', resize);
      el.remove();
      vrButton?.remove();
      void renderer.xr.getSession()?.end();
    },
    setSpeaking(s) {
      speaking = s;
    },
    onPushToTalk(cb) {
      pttListeners.push(cb);
    },
    setVolume(v) {
      volume = v;
    },
  };
}
