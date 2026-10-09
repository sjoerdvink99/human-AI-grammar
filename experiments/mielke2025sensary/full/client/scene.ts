// tool_1 — the AR scene: patient phantom, robot with probe, virtual dummy probe, ultrasound monitor
// with screen markers, and the operator's head (camera).
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { robotDirToWorld, robotToWorld, type HeadPose, type ScreenMarkers } from '../shared/anchor';
import { probeAxis, probeLateral, scale, add, v, type Vec3 } from '../shared/math';
import { surfaceHeight, PHANTOM_EXTENT } from '../shared/phantom';
import type { Pose } from '../shared/types';

const PROBE_LEN = 120; // mm
const toV3 = (p: Vec3) => new THREE.Vector3(p.x, p.y, p.z);

function makeProbe(material: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  // local frame: tip at origin, body along +y (opposite to the probe axis), lateral along x
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.012, PROBE_LEN / 1000, 20), material);
  body.position.y = PROBE_LEN / 2000 + 0.01;
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.02, 0.014), material);
  head.position.y = 0.01;
  g.add(body, head);
  return g;
}

/** Orient a probe group so its local -y equals the probe axis and local x equals the lateral direction. */
function setProbePose(g: THREE.Object3D, pose: Pose) {
  const tip = robotToWorld(pose.position);
  const axisW = robotDirToWorld(probeAxis(pose.orientation));
  const latW = robotDirToWorld(probeLateral(pose.orientation));
  const yAxis = new THREE.Vector3(-axisW.x, -axisW.y, -axisW.z);
  const xAxis = new THREE.Vector3(latW.x, latW.y, latW.z);
  const zAxis = new THREE.Vector3().crossVectors(xAxis, yAxis).normalize();
  g.position.copy(toV3(tip));
  g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis));
}

function cylinderBetween(mesh: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3) {
  const d = new THREE.Vector3().subVectors(b, a);
  mesh.position.copy(a).addScaledVector(d, 0.5);
  mesh.scale.set(1, d.length(), 1);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
}

function markerTexture(id: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = '#000'; ctx.fillRect(4, 4, 56, 56);
  // deterministic 4×4 bit pattern per id
  for (let i = 0; i < 16; i++) {
    const bit = ((id * 2654435761) >>> i) & 1;
    if (bit) { ctx.fillStyle = '#fff'; ctx.fillRect(12 + (i % 4) * 10, 12 + Math.floor(i / 4) * 10, 10, 10); }
  }
  return new THREE.CanvasTexture(c);
}

export class ArScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  readonly probe: THREE.Group;
  readonly dummyProbe: THREE.Group;
  readonly usTexture: THREE.CanvasTexture;
  readonly monitor = new THREE.Group();
  private readonly markers: THREE.Mesh[] = [];
  private readonly arm: { base: THREE.Vector3; links: THREE.Mesh[]; joints: THREE.Mesh[] };
  private readonly contactRing: THREE.Mesh;

  constructor(private container: HTMLElement, usCanvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    container.appendChild(this.renderer.domElement);
    this.scene.background = new THREE.Color(0x15181b);

    this.camera = new THREE.PerspectiveCamera(55, 1, 0.01, 20);
    this.camera.position.set(0.5, 1.55, 1.05);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(-0.18, 1.0, -0.2);
    this.controls.mouseButtons = { LEFT: null as any, MIDDLE: null as any, RIGHT: THREE.MOUSE.ROTATE };
    this.controls.enableZoom = false;
    this.controls.enablePan = false;
    this.controls.minPolarAngle = 0.2;
    this.controls.maxPolarAngle = 1.45;
    this.controls.update();
    this.renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());

    // lights
    this.scene.add(new THREE.HemisphereLight(0xdde6ff, 0x202020, 1.1));
    const dir = new THREE.DirectionalLight(0xffffff, 1.4);
    dir.position.set(1, 3, 2);
    this.scene.add(dir);

    // floor + table
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), new THREE.MeshStandardMaterial({ color: 0x24282c }));
    floor.rotation.x = -Math.PI / 2;
    this.scene.add(floor, new THREE.GridHelper(8, 32, 0x333333, 0x2a2a2a));
    const table = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.78, 1.9), new THREE.MeshStandardMaterial({ color: 0x3d4650 }));
    table.position.set(0, 0.39, -0.3);
    this.scene.add(table);

    // patient phantom (skin surface from the same function the robot simulator uses)
    const ex = PHANTOM_EXTENT.x, ey = PHANTOM_EXTENT.y;
    const geo = new THREE.PlaneGeometry((2 * ex) / 1000, (2 * ey) / 1000, 60, 40);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const xr = pos.getX(i) * 1000, yr = pos.getY(i) * 1000;
      const w = robotToWorld(v(xr, yr, surfaceHeight(xr, yr)));
      pos.setXYZ(i, w.x, w.y, w.z);
    }
    geo.computeVertexNormals();
    const skin = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xd9a58a, roughness: 0.7, side: THREE.DoubleSide }));
    this.scene.add(skin);
    const block = new THREE.Mesh(
      new THREE.BoxGeometry((2 * ex) / 1000, 0.02, (2 * ey) / 1000),
      new THREE.MeshStandardMaterial({ color: 0xb98a74 }),
    );
    block.position.copy(toV3(robotToWorld(v(0, 0, -10))));
    this.scene.add(block);

    // contact ring shows where the probe touches the skin
    this.contactRing = new THREE.Mesh(new THREE.RingGeometry(0.02, 0.026, 32), new THREE.MeshBasicMaterial({ color: 0x9be7ff, side: THREE.DoubleSide, transparent: true, opacity: 0.7 }));
    this.contactRing.rotation.x = -Math.PI / 2;
    this.scene.add(this.contactRing);

    // robot arm (visual only; joints follow a simple two-link IK to the probe)
    const armMat = new THREE.MeshStandardMaterial({ color: 0xeeeeee, metalness: 0.2, roughness: 0.4 });
    const jointMat = new THREE.MeshStandardMaterial({ color: 0x555a60 });
    const base = new THREE.Vector3(0, 0.78, -0.75);
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.12, 24), jointMat);
    pedestal.position.copy(base).add(new THREE.Vector3(0, 0.06, 0));
    this.scene.add(pedestal);
    const links = [0, 1, 2].map(() => new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1, 16), armMat));
    const joints = [0, 1, 2].map(() => new THREE.Mesh(new THREE.SphereGeometry(0.035, 16, 12), jointMat));
    links.forEach((l) => this.scene.add(l));
    joints.forEach((j) => this.scene.add(j));
    this.arm = { base, links, joints };

    // probe and dummy probe
    this.probe = makeProbe(new THREE.MeshStandardMaterial({ color: 0x6b7a8a, metalness: 0.3, roughness: 0.4 }));
    this.dummyProbe = makeProbe(new THREE.MeshBasicMaterial({ color: 0x52d6ff, transparent: true, opacity: 0.35, depthWrite: false }));
    this.scene.add(this.probe, this.dummyProbe);

    // ultrasound monitor with four screen markers
    this.usTexture = new THREE.CanvasTexture(usCanvas);
    this.usTexture.colorSpace = THREE.SRGBColorSpace;
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.36, 0.02), new THREE.MeshStandardMaterial({ color: 0x111111 }));
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.3), new THREE.MeshBasicMaterial({ map: this.usTexture }));
    screen.position.z = 0.011;
    this.monitor.add(frame, screen);
    const corners: [number, number][] = [[-0.18, 0.15], [0.18, 0.15], [0.18, -0.15], [-0.18, -0.15]];
    corners.forEach(([x, y], i) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.04, 0.04), new THREE.MeshBasicMaterial({ map: markerTexture(i + 1) }));
      m.position.set(x, y, 0.012);
      this.monitor.add(m);
      this.markers.push(m);
    });
    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.5), jointMat);
    stand.position.set(0, -0.43, -0.02);
    this.monitor.add(stand);
    this.monitor.position.set(-0.62, 1.32, -0.45);
    this.monitor.lookAt(0.3, 1.4, 0.9);
    this.scene.add(this.monitor);

    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
  }

  resize() {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / Math.max(h, 1);
    this.camera.updateProjectionMatrix();
  }

  setRobotPose(pose: Pose, inContact: boolean) {
    setProbePose(this.probe, pose);
    // contact ring on the skin under the tip
    const { x, y } = pose.position;
    this.contactRing.visible = inContact;
    this.contactRing.position.copy(toV3(robotToWorld(v(x, y, surfaceHeight(x, y) + 0.5))));
    // arm IK: wrist above the probe handle
    const top = robotToWorld(add(pose.position, scale(probeAxis(pose.orientation), -(PROBE_LEN + 60))));
    const wrist = toV3(top);
    const shoulder = this.arm.base.clone().add(new THREE.Vector3(0, 0.33, 0));
    const L = 0.42;
    const d = wrist.clone().sub(shoulder);
    const dist = Math.min(d.length(), 2 * L - 1e-3);
    const mid = shoulder.clone().addScaledVector(d.clone().normalize(), dist / 2);
    const h = Math.sqrt(Math.max(L * L - (dist / 2) ** 2, 0));
    const sideAxis = new THREE.Vector3().crossVectors(d, new THREE.Vector3(0, 1, 0)).normalize();
    const bendDir = new THREE.Vector3().crossVectors(sideAxis, d).normalize();
    if (bendDir.y < 0) bendDir.negate();
    const elbow = mid.addScaledVector(bendDir, h);
    cylinderBetween(this.arm.links[0], this.arm.base.clone().add(new THREE.Vector3(0, 0.1, 0)), shoulder);
    cylinderBetween(this.arm.links[1], shoulder, elbow);
    cylinderBetween(this.arm.links[2], elbow, wrist);
    this.arm.joints[0].position.copy(shoulder);
    this.arm.joints[1].position.copy(elbow);
    this.arm.joints[2].position.copy(wrist);
  }

  setDummyPose(pose: Pose, visible: boolean) {
    setProbePose(this.dummyProbe, pose);
    this.dummyProbe.visible = visible;
  }

  /** head_pose_1 — the operator's head (AR headset) pose in world coordinates. */
  headPose(): HeadPose {
    const p = this.camera.position, q = this.camera.quaternion;
    return { position: v(p.x, p.y, p.z), orientation: { x: q.x, y: q.y, z: q.z, w: q.w } };
  }

  /**
   * screen_markers_1 — marker tracking from the headset's view: the four corner markers are
   * "detected" when all are inside the view frustum and facing the camera; detections carry ~1 mm jitter.
   */
  detectScreenMarkers(): ScreenMarkers {
    this.monitor.updateMatrixWorld();
    const frustum = new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse),
    );
    const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(this.monitor.getWorldQuaternion(new THREE.Quaternion()));
    const out: Vec3[] = [];
    for (const m of this.markers) {
      const wp = m.getWorldPosition(new THREE.Vector3());
      if (!frustum.containsPoint(wp)) return null;
      const toCam = this.camera.position.clone().sub(wp).normalize();
      if (toCam.dot(normal) < 0.15) return null;
      const j = () => (Math.random() - 0.5) * 0.002;
      out.push(v(wp.x + j(), wp.y + j(), wp.z + j()));
    }
    return out as unknown as ScreenMarkers;
  }

  render() {
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }
}

