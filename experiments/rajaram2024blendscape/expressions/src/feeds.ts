// video_feeds: the live participant sources. There is no networking layer, so every
// "participant" is a local source: the webcam, an uploaded video/image, or a demo feed.
import { FEED_H, FEED_W, type Feed } from './types';

let counter = 0;
const nextId = () => `p${++counter}`;

export async function webcamFeed(): Promise<Feed> {
  const stream = await navigator.mediaDevices.getUserMedia({ video: { width: FEED_W, height: FEED_H }, audio: false });
  const video = document.createElement('video');
  video.srcObject = stream;
  video.muted = true;
  video.playsInline = true;
  await video.play();
  return {
    id: nextId(),
    name: 'You (camera)',
    kind: 'webcam',
    source: video,
    stop: () => stream.getTracks().forEach((t) => t.stop()),
  };
}

export async function fileFeed(file: File): Promise<Feed> {
  const url = URL.createObjectURL(file);
  const name = file.name.replace(/\.[^.]+$/, '');
  if (file.type.startsWith('video/')) {
    const video = document.createElement('video');
    video.src = url;
    video.loop = true;
    video.muted = true;
    video.playsInline = true;
    await video.play();
    return { id: nextId(), name, kind: 'video', source: video, stop: () => URL.revokeObjectURL(url) };
  }
  const img = new Image();
  img.src = url;
  await img.decode();
  return { id: nextId(), name, kind: 'image', source: img };
}

// ---------- demo participants (animated, with a ground-truth matte) ----------
interface DemoLook {
  name: string;
  wall: string;
  wall2: string;
  floor: string;
  shirt: string;
  skin: string;
  hair: string;
  props: 'shelf' | 'window' | 'plant' | 'poster';
}

const LOOKS: DemoLook[] = [
  { name: 'Ana (demo)', wall: '#d9c7a8', wall2: '#c4ae8a', floor: '#7a5a3c', shirt: '#2f6f8f', skin: '#c99b77', hair: '#2b1d14', props: 'shelf' },
  { name: 'Ben (demo)', wall: '#9fb8c9', wall2: '#86a2b6', floor: '#4f5b66', shirt: '#b5473a', skin: '#8d5a3b', hair: '#121212', props: 'window' },
  { name: 'Chen (demo)', wall: '#cfd8c4', wall2: '#b4c2a5', floor: '#6b6b52', shirt: '#e0b23a', skin: '#e8c4a0', hair: '#3a2a1a', props: 'plant' },
  { name: 'Dee (demo)', wall: '#e3c3c9', wall2: '#cfa5ae', floor: '#5d4048', shirt: '#4a4a8f', skin: '#a8714f', hair: '#5a3b22', props: 'poster' },
];

let demoIndex = 0;

export function demoFeed(): Feed {
  const look = LOOKS[demoIndex++ % LOOKS.length];
  const canvas = document.createElement('canvas');
  canvas.width = FEED_W;
  canvas.height = FEED_H;
  const matte = document.createElement('canvas');
  matte.width = FEED_W;
  matte.height = FEED_H;
  const ctx = canvas.getContext('2d')!;
  const mctx = matte.getContext('2d')!;
  const phase = Math.random() * 10;
  let raf = 0;
  const frame = (t: number) => {
    const s = t / 1000 + phase;
    const dx = Math.sin(s * 0.8) * 14;
    const dy = Math.sin(s * 1.7) * 3;
    drawRoom(ctx, look);
    drawPerson(ctx, look, dx, dy, false);
    mctx.clearRect(0, 0, FEED_W, FEED_H); // matte: transparent background, opaque person
    drawPerson(mctx, look, dx, dy, true);
  };
  const loop = (t: number) => {
    frame(t);
    raf = requestAnimationFrame(loop);
  };
  frame(performance.now());
  raf = requestAnimationFrame(loop);
  return { id: nextId(), name: look.name, kind: 'demo', source: canvas, matte, stop: () => cancelAnimationFrame(raf) };
}

function drawRoom(c: CanvasRenderingContext2D, l: DemoLook) {
  const g = c.createLinearGradient(0, 0, 0, FEED_H);
  g.addColorStop(0, l.wall);
  g.addColorStop(1, l.wall2);
  c.fillStyle = g;
  c.fillRect(0, 0, FEED_W, FEED_H);
  c.fillStyle = l.floor;
  c.fillRect(0, FEED_H * 0.82, FEED_W, FEED_H * 0.18);
  if (l.props === 'shelf') {
    c.fillStyle = '#6b4a2e';
    c.fillRect(40, 60, 170, 300);
    const colors = ['#a33', '#36a', '#3a6', '#cc8a2a', '#714c99'];
    for (let r = 0; r < 4; r++) {
      c.fillStyle = '#4a321e';
      c.fillRect(40, 60 + r * 75 + 68, 170, 7);
      for (let b = 0; b < 7; b++) {
        c.fillStyle = colors[(r + b) % colors.length];
        c.fillRect(50 + b * 22, 60 + r * 75 + 18, 16, 50);
      }
    }
  } else if (l.props === 'window') {
    c.fillStyle = '#eef6ff';
    c.fillRect(420, 50, 180, 220);
    const sky = c.createLinearGradient(0, 60, 0, 260);
    sky.addColorStop(0, '#7fb6e8');
    sky.addColorStop(1, '#d8ecff');
    c.fillStyle = sky;
    c.fillRect(430, 60, 160, 200);
    c.fillStyle = '#eef6ff';
    c.fillRect(505, 60, 10, 200);
    c.fillRect(430, 155, 160, 10);
  } else if (l.props === 'plant') {
    c.fillStyle = '#8b5a3c';
    c.fillRect(480, 300, 80, 90);
    c.fillStyle = '#3d7a3a';
    for (let i = 0; i < 9; i++) {
      c.beginPath();
      c.ellipse(520 + Math.cos(i) * 40, 260 - (i % 3) * 30, 22, 50, i * 0.7, 0, Math.PI * 2);
      c.fill();
    }
  } else {
    c.fillStyle = '#2d3a5c';
    c.fillRect(60, 70, 150, 200);
    c.fillStyle = '#f2c14e';
    c.beginPath();
    c.arc(135, 150, 45, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#e86a5c';
    c.fillRect(80, 220, 110, 30);
  }
}

function drawPerson(c: CanvasRenderingContext2D, l: DemoLook, dx: number, dy: number, matte: boolean) {
  const cx = FEED_W / 2 + dx;
  const top = 120 + dy;
  const fill = (col: string) => (c.fillStyle = matte ? '#fff' : col);
  // torso
  fill(l.shirt);
  c.beginPath();
  c.moveTo(cx - 150, FEED_H);
  c.bezierCurveTo(cx - 150, top + 230, cx - 110, top + 180, cx - 40, top + 175);
  c.lineTo(cx + 40, top + 175);
  c.bezierCurveTo(cx + 110, top + 180, cx + 150, top + 230, cx + 150, FEED_H);
  c.closePath();
  c.fill();
  // neck
  fill(l.skin);
  c.fillRect(cx - 22, top + 130, 44, 55);
  // head
  c.beginPath();
  c.ellipse(cx, top + 85, 58, 72, 0, 0, Math.PI * 2);
  c.fill();
  // hair
  fill(l.hair);
  c.beginPath();
  c.ellipse(cx, top + 45, 62, 42, 0, Math.PI, Math.PI * 2);
  c.fill();
  if (!matte) {
    c.fillStyle = '#222';
    c.beginPath();
    c.arc(cx - 20, top + 85, 5, 0, Math.PI * 2);
    c.arc(cx + 20, top + 85, 5, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = '#7a3b2e';
    c.lineWidth = 3;
    c.beginPath();
    c.arc(cx, top + 108, 16, 0.2, Math.PI - 0.2);
    c.stroke();
  }
}
