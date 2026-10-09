// [tool_2 modify]: snapshot_1 -> snapshot_2. Face detection (MediaPipe BlazeFace, runs locally in
// the browser) followed by a strong blur over every detected face, before the image leaves the device.
import { FaceDetector, FilesetResolver } from "@mediapipe/tasks-vision";

let detectorPromise: Promise<FaceDetector> | null = null;

function getDetector(): Promise<FaceDetector> {
  detectorPromise ??= FilesetResolver.forVisionTasks("/mediapipe-wasm").then((fileset) =>
    FaceDetector.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: "/models/blaze_face_short_range.tflite" },
      runningMode: "IMAGE",
      minDetectionConfidence: 0.4,
    }),
  );
  return detectorPromise;
}

/** Start loading the model early so the first query is not delayed. */
export const preloadFaceDetector = () => getDetector().catch(() => undefined);

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not decode snapshot"));
    img.src = src;
  });
}

export async function blurFaces(snapshot1: string): Promise<{ snapshot2: string; faces: number }> {
  const img = await loadImage(snapshot1);
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(img, 0, 0);

  const detector = await getDetector();
  const { detections } = detector.detect(img);
  const blurPx = Math.max(12, Math.round(Math.max(canvas.width, canvas.height) / 40));

  for (const d of detections) {
    const b = d.boundingBox;
    if (!b) continue;
    // Pad the box so hair, ears and chin are covered as well.
    const padX = b.width * 0.25, padY = b.height * 0.35;
    const x = Math.max(0, b.originX - padX), y = Math.max(0, b.originY - padY);
    const w = Math.min(canvas.width - x, b.width + 2 * padX), h = Math.min(canvas.height - y, b.height + 2 * padY);
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
    ctx.clip();
    ctx.filter = `blur(${blurPx}px)`;
    // Draw the blurred source twice to defeat edge bleed-through of detail.
    ctx.drawImage(img, 0, 0);
    ctx.drawImage(canvas, 0, 0);
    ctx.restore();
  }
  return { snapshot2: canvas.toDataURL("image/jpeg", 0.85), faces: detections.length };
}
