// Copies the MediaPipe wasm runtime into public/ so segmentation works offline.
import { cpSync, mkdirSync } from 'node:fs';
mkdirSync('public/mediapipe', { recursive: true });
cpSync('node_modules/@mediapipe/tasks-vision/wasm', 'public/mediapipe', { recursive: true });
console.log('copied mediapipe wasm to public/mediapipe');
