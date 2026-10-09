import express from "express";
import multer from "multer";
import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import * as ops from "./operations";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const UPLOADS = path.join(root, "uploads");
fs.mkdirSync(UPLOADS, { recursive: true });

const ALLOWED = { "image/png": ".png", "image/jpeg": ".jpg", "image/gif": ".gif", "image/webp": ".webp" } as const;

const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOADS,
    filename: (_req, file, cb) =>
      cb(null, crypto.randomUUID() + ALLOWED[file.mimetype as keyof typeof ALLOWED]),
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => cb(null, file.mimetype in ALLOWED),
});

const app = express();
app.use(express.json({ limit: "5mb" }));
app.use("/uploads", express.static(UPLOADS));

// r1 — image upload
app.post("/api/image", upload.single("image"), (req, res) => {
  if (!req.file) return res.status(400).json({ error: "Upload a PNG, JPEG, GIF or WebP image (max 10 MB)." });
  res.json({ imageId: req.file.filename, imageUrl: `/uploads/${req.file.filename}` });
});

function imagePathOf(imageId: unknown): string {
  if (typeof imageId !== "string" || !/^[\w-]+\.(png|jpg|gif|webp)$/.test(imageId)) throw new Error("Missing image (r1).");
  const p = path.join(UPLOADS, imageId);
  if (!fs.existsSync(p)) throw new Error("Image not found on server; upload it again.");
  return p;
}

type Op = (a: any) => Promise<unknown>;
const route = (name: string, op: Op) =>
  app.post(`/api/${name}`, async (req, res) => {
    const started = Date.now();
    try {
      const { imageId, ...rest } = req.body ?? {};
      const items = await op({ ...rest, imagePath: imagePathOf(imageId) });
      console.log(`[${name}] ok in ${Date.now() - started} ms`);
      res.json({ items });
    } catch (e) {
      console.error(`[${name}] failed:`, e);
      res.status(500).json({ error: e instanceof Error ? e.message : String(e) });
    }
  });

route("extract-elements", ops.extractElements); // step 1
route("extract-facts", ops.extractFacts); // step 3
route("generate-insights", ops.generateInsights); // step 5
route("compose-drafts", ops.composeDrafts); // step 7
route("compose-criteria", ops.composeCriteria); // step 10
route("refine-criteria", ops.refineCriteria); // step 12
route("evaluate-drafts", ops.evaluateDrafts); // step 13
route("check-grounding", ops.checkGrounding); // step 15
route("compose-revisions", ops.composeRevisions); // step 17
route("final-report", ops.finalReport); // step 18

if (process.env.NODE_ENV === "production") {
  const dist = path.join(root, "dist");
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const PORT = Number(process.env.PORT ?? 8791);
app
  .listen(PORT, () => console.log(`System X server on http://localhost:${PORT}`))
  .on("error", (e) => {
    console.error(`Could not listen on port ${PORT}: ${e.message}. Set PORT to another value.`);
    process.exit(1);
  });
