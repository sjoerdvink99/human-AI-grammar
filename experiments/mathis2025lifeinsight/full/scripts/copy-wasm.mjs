// Copies the MediaPipe wasm runtime into client/public so face detection (tool_2) runs fully offline.
import { cpSync, existsSync, mkdirSync } from "node:fs";
const src = "node_modules/@mediapipe/tasks-vision/wasm";
const dst = "client/public/mediapipe-wasm";
if (existsSync(src)) { mkdirSync(dst, { recursive: true }); cpSync(src, dst, { recursive: true }); }
