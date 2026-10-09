// Process 12: (scene_1 + webcam_view_1) -> [human specify] -> calibration_1 (instruction spatial)
//   -> [tool_1 modify] -> aligned_camera_1 (record) -> [tool_1 translate] -> mixed_reality_view_1
import * as THREE from 'three';
import type { AppContext, Mode } from '../context';
import { toHelperLayer } from '../context';
import { el, section, button, slider, checkbox, hex } from '../ui';
import { CALIBRATION_MARKERS } from '../scene';
import { poseFromHomography, AlignedCamera, CalibrationPoint } from '../calibrate';
import { makeCameraModel } from '../render';

export function mixedMode(ctx: AppContext): Mode {
  const webcamCanvas = el('canvas', { class: 'webcam' });
  const mrCanvas = el('canvas', { class: 'webcam' });
  const scratch = document.createElement('canvas');
  const video = el('video', { muted: '', playsinline: '' });
  video.muted = true;
  /** webcam_view: the current source (live webcam, synthetic test photo, or uploaded image) */
  let source: HTMLVideoElement | HTMLCanvasElement | HTMLImageElement | null = null;
  let srcW = 960;
  let srcH = 720;
  let stream: MediaStream | null = null;
  let clicks: [number, number][] = [];
  let fov = 50;
  let opacity = 0.85;
  let showRoom = false;
  let aligned: AlignedCamera | null = null;
  let truth: THREE.PerspectiveCamera | null = null;
  const alignedCam = new THREE.PerspectiveCamera(50, 4 / 3, 0.05, 120);
  const model = toHelperLayer(makeCameraModel(0x00e5ff, 'Webcam'));
  model.visible = false;
  ctx.helpers.add(model);
  const status = el('div', { class: 'small' });
  const record = el('pre', { class: 'mono small record' }, '—');
  const upload = el('input', { type: 'file', accept: 'image/*' });

  const next = () => CALIBRATION_MARKERS[clicks.length];
  function prompt() {
    const n = next();
    status.innerHTML = n ? `Click marker <b style="color:${hex(n.color)}">${n.id}</b> (${['red', 'green', 'blue', 'yellow'][clicks.length]}) in the camera image.` : 'Calibrated. Reset to click again.';
  }
  function stopStream() {
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
  }
  function setSource(s: typeof source, w: number, h: number) {
    source = s;
    srcW = w;
    srcH = h;
    clicks = [];
    aligned = null;
    model.visible = false;
    record.textContent = '—';
    prompt();
  }
  async function startWebcam() {
    stopStream();
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { width: 960, height: 720 } });
      video.srcObject = stream;
      await video.play();
      truth = null;
      setSource(video, video.videoWidth || 960, video.videoHeight || 720);
      status.innerHTML += '<br><span class="muted">Place four marks on your floor forming a square (A→B→C→D around it) and click them in order.</span>';
    } catch {
      status.textContent = 'Webcam not available — use the synthetic test photo or upload an image.';
    }
  }
  /** synthetic webcam image: the scene photographed from a hidden pose (ground truth known). */
  function syntheticPhoto() {
    stopStream();
    const cam = new THREE.PerspectiveCamera(50, 4 / 3, 0.05, 120);
    const a = Math.random() * Math.PI * 2;
    const r = 9 + Math.random() * 4;
    cam.position.set(Math.cos(a) * r, 3 + Math.random() * 4, Math.sin(a) * r);
    cam.lookAt((Math.random() - 0.5) * 2, 0, (Math.random() - 0.5) * 2);
    cam.updateMatrixWorld();
    const c = document.createElement('canvas');
    ctx.renderer.render(ctx.sim.scene, cam, c, { size: { w: 960, h: 720 } });
    const g = c.getContext('2d')!;
    g.fillStyle = 'rgba(255,220,180,0.08)';
    g.fillRect(0, 0, 960, 720);
    truth = cam;
    setSource(c, 960, 720);
    fov = 50;
    fovSlider.set(50);
  }
  upload.addEventListener('change', () => {
    const f = upload.files?.[0];
    if (!f) return;
    stopStream();
    const img = new Image();
    img.onload = () => {
      truth = null;
      setSource(img, img.naturalWidth, img.naturalHeight);
    };
    img.src = URL.createObjectURL(f);
  });

  // [tool_1 modify]: calibration -> aligned_camera
  function solve() {
    if (clicks.length !== 4) return;
    const pts: CalibrationPoint[] = CALIBRATION_MARKERS.map((m, i) => ({ world: m.xz, image: clicks[i] }));
    try {
      aligned = poseFromHomography(pts, srcW, srcH, fov);
    } catch (e) {
      status.textContent = String(e);
      return;
    }
    alignedCam.position.set(...aligned.position);
    alignedCam.quaternion.set(...aligned.quaternion);
    alignedCam.fov = fov;
    alignedCam.updateMatrixWorld();
    model.position.copy(alignedCam.position);
    model.quaternion.copy(alignedCam.quaternion);
    model.visible = true;
    const out: Record<string, unknown> = {
      position: aligned.position.map((n) => +n.toFixed(3)),
      quaternion: aligned.quaternion.map((n) => +n.toFixed(4)),
      fov,
      reprojectionError_px: +aligned.reprojectionError.toFixed(2),
    };
    if (truth) out.groundTruthPositionError_m = +truth.position.distanceTo(alignedCam.position).toFixed(3);
    record.textContent = JSON.stringify(out, null, 1);
  }
  const fovSlider = slider('Webcam fov (assumed)', 20, 100, 1, fov, (v) => ((fov = v), solve()), undefined, '°');

  webcamCanvas.addEventListener('click', (e) => {
    if (!source || clicks.length >= 4) return;
    const r = webcamCanvas.getBoundingClientRect();
    clicks.push([((e.clientX - r.left) / r.width) * srcW, ((e.clientY - r.top) / r.height) * srcH]);
    prompt();
    solve();
  });

  function drawSource(target: HTMLCanvasElement) {
    const w = Math.min(1280, Math.round(target.clientWidth * Math.min(devicePixelRatio, 1.5)));
    const h = Math.round((w * srcH) / srcW);
    if (target.width !== w || target.height !== h) {
      target.width = w;
      target.height = h;
    }
    target.style.aspectRatio = `${srcW} / ${srcH}`;
    const g = target.getContext('2d')!;
    if (source) g.drawImage(source, 0, 0, w, h);
    else {
      g.fillStyle = '#111';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#888';
      g.font = '16px system-ui';
      g.fillText('No camera image yet', 20, 30);
    }
    return { g, w, h };
  }

  return {
    key: 'mixed',
    label: 'Mixed reality',
    processes: 'P12',
    hint: 'Align the virtual scene with a real camera: click the four floor markers A–D in the camera image.',
    orbitLeft: true,
    mount(side) {
      if (!source) syntheticPhoto();
      side.append(
        section(
          'Webcam view (webcam_view_1) — click to calibrate',
          el('div', { class: 'row' }, button('Use webcam', startWebcam), button('Synthetic test photo', syntheticPhoto), upload),
          el('div', { class: 'viewwrap' }, webcamCanvas),
          status,
          el('div', { class: 'row' }, button('Reset clicks', () => setSource(source, srcW, srcH))),
          fovSlider.row,
          el('details', { open: '' }, el('summary', {}, 'aligned_camera record'), record),
        ),
        section(
          'Mixed reality view (mixed_reality_view_1)',
          el('div', { class: 'viewwrap' }, mrCanvas),
          slider('Virtual layer opacity', 0, 1, 0.05, opacity, (v) => (opacity = v)).row,
          checkbox('Show virtual room (floor & walls)', showRoom, (v) => (showRoom = v)).row,
        ),
      );
      prompt();
    },
    unmount() {
      stopStream();
      if (source === video) source = null;
    },
    update() {},
    render() {
      const { g, w, h } = drawSource(webcamCanvas);
      clicks.forEach(([u, v], i) => {
        const x = (u / srcW) * w;
        const y = (v / srcH) * h;
        g.strokeStyle = hex(CALIBRATION_MARKERS[i].color);
        g.lineWidth = 3;
        g.beginPath();
        g.arc(x, y, 9, 0, Math.PI * 2);
        g.moveTo(x - 14, y);
        g.lineTo(x + 14, y);
        g.moveTo(x, y - 14);
        g.lineTo(x, y + 14);
        g.stroke();
        g.fillStyle = '#fff';
        g.font = 'bold 14px system-ui';
        g.fillText(CALIBRATION_MARKERS[i].id, x + 10, y - 10);
      });
      const mr = drawSource(mrCanvas);
      if (aligned) {
        ctx.sim.setRoomVisible(showRoom);
        ctx.renderer.render(ctx.sim.scene, alignedCam, scratch, { size: { w: mr.w, h: mr.h } });
        ctx.sim.setRoomVisible(true);
        mr.g.globalAlpha = opacity;
        mr.g.drawImage(scratch, 0, 0);
        mr.g.globalAlpha = 1;
      } else {
        mr.g.fillStyle = 'rgba(0,0,0,0.5)';
        mr.g.fillRect(0, 0, mr.w, 28);
        mr.g.fillStyle = '#fff';
        mr.g.font = '14px system-ui';
        mr.g.fillText('Calibrate to overlay the virtual scene', 10, 19);
      }
    },
  };
}
