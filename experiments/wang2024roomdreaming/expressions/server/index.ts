import express from "express";
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { z } from "zod";
import { ControlsSchema, DepthMapSchema, SegmentationMapSchema } from "../shared/types.ts";
import { expandDirections, extractDepth, extractSegmentation, generateDesignImage } from "./steps.ts";

const ROOT = path.resolve(import.meta.dirname, "..");
const UPLOADS = path.join(ROOT, "data", "uploads");
const PORT = Number(process.env.PORT || 8787);

const app = express();
app.use(express.json({ limit: "20mb" }));

const wrap =
  (fn: (req: express.Request, res: express.Response) => Promise<unknown>) =>
  (req: express.Request, res: express.Response) =>
    fn(req, res).catch((e: unknown) => {
      const msg = e instanceof z.ZodError ? `invalid request: ${e.issues[0]?.message}` : (e as Error).message;
      console.error(msg);
      res.status(e instanceof z.ZodError ? 400 : 500).json({ error: msg });
    });

function uploadPath(id: string): string {
  if (!/^[a-f0-9]{16}$/.test(id)) throw new z.ZodError([{ code: "custom", message: "bad room id", path: ["id"] }]);
  return path.join(UPLOADS, `${id}.jpg`);
}

/** Store room_image. */
app.post(
  "/api/room",
  wrap(async (req, res) => {
    const { dataUrl } = z.object({ dataUrl: z.string().startsWith("data:image/") }).parse(req.body);
    const b64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
    const id = crypto.randomBytes(8).toString("hex");
    await fs.mkdir(UPLOADS, { recursive: true });
    await fs.writeFile(uploadPath(id), Buffer.from(b64, "base64"));
    res.json({ id });
  }),
);

/** [model_1 extract] */
app.post(
  "/api/room/:id/segmentation",
  wrap(async (req, res) => {
    res.json(await extractSegmentation(uploadPath(String(req.params.id))));
  }),
);

/** [model_2 extract] */
app.post(
  "/api/room/:id/depth",
  wrap(async (req, res) => {
    res.json(await extractDepth(uploadPath(String(req.params.id))));
  }),
);

/** [model_3 expand]~ */
app.post(
  "/api/directions",
  wrap(async (req, res) => {
    const body = z
      .object({
        roomId: z.string().optional(),
        requirements: z.string().max(4000),
        controls: ControlsSchema,
        preferredPrompts: z.array(z.string()).max(50),
        segmentation: SegmentationMapSchema,
        depth: DepthMapSchema,
        previousDirections: z.array(z.string()).max(60).optional(),
      })
      .parse(req.body);
    const directions = await expandDirections({
      ...body,
      roomImagePath: body.roomId ? uploadPath(body.roomId) : undefined,
    });
    res.json({ directions });
  }),
);

/** [model_4 generate]~ (one image prompt per call; the client runs them in parallel) */
app.post(
  "/api/generate",
  wrap(async (req, res) => {
    const body = z
      .object({
        imagePrompt: z.string().min(1).max(6000),
        segmentation: SegmentationMapSchema,
        depth: DepthMapSchema,
        controls: ControlsSchema,
        aspect: z.number().min(0.3).max(3),
      })
      .parse(req.body);
    res.json({ svg: await generateDesignImage(body) });
  }),
);

if (process.env.NODE_ENV === "production") {
  const dist = path.join(ROOT, "dist");
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

app.listen(PORT, () => console.log(`System X server on http://localhost:${PORT}`));
