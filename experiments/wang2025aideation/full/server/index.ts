// HTTP API. Each endpoint implements one transformation from design.json; the client chains them.
import express from "express";
import multer from "multer";
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { z } from "zod";
import {
  brainstormDescriptions,
  captionImage,
  combineDescriptions,
  extractKeywords,
  generateImage,
  refineDescriptions,
} from "./models.ts";
import { searchImages } from "./search.ts";
import { KeywordsSchema } from "./validate.ts";

const DATA = resolve(process.env.DATA_DIR ?? "server/data");
const IMAGES = join(DATA, "images"); // generated ideas (model_4)
const UPLOADS = join(DATA, "uploads"); // input_image + downloaded reference_image
for (const d of [IMAGES, UPLOADS]) mkdirSync(d, { recursive: true });

const app = express();
app.use(express.json({ limit: "2mb" }));
app.use("/files/images", express.static(IMAGES, { maxAge: "1d" }));
app.use("/files/uploads", express.static(UPLOADS, { maxAge: "1d" }));

const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOADS,
    filename: (_req, file, cb) => cb(null, `${randomUUID()}.${extFor(file.mimetype)}`),
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => cb(null, /^image\/(png|jpe?g|webp|gif)$/.test(file.mimetype)),
});

function extFor(mime: string) {
  return mime.includes("png") ? "png" : mime.includes("webp") ? "webp" : mime.includes("gif") ? "gif" : "jpg";
}

const scores = z.array(z.number().min(0).max(1)).min(1).max(10);

type Handler = (req: express.Request) => Promise<unknown>;
const route = (fn: Handler): express.RequestHandler => async (req, res) => {
  try {
    res.json(await fn(req));
  } catch (e) {
    const msg = e instanceof z.ZodError ? `invalid input: ${e.issues[0]?.message}` : (e as Error).message;
    console.error(`[${req.path}]`, msg);
    res.status(e instanceof z.ZodError ? 400 : 502).json({ error: msg });
  }
};

// input_image upload (process 2)
app.post("/api/upload", upload.single("image"), (req, res) => {
  if (!req.file) return void res.status(400).json({ error: "an image file (png, jpg, webp, gif) is required" });
  res.json({ id: req.file.filename, url: `/files/uploads/${req.file.filename}` });
});

// model_1 translate — image → caption (P2: uploaded input_image; P5: picked reference_image)
app.post(
  "/api/caption",
  route(async (req) => {
    const body = z
      .object({ uploadId: z.string().regex(/^[\w-]+\.\w+$/).optional(), url: z.string().url().optional() })
      .refine((b) => b.uploadId || b.url, "uploadId or url required")
      .parse(req.body);
    let path: string;
    if (body.uploadId) {
      path = join(UPLOADS, body.uploadId);
      if (!existsSync(path)) throw new Error("upload not found");
    } else {
      path = await downloadImage(body.url!);
    }
    return { caption: await captionImage(path) };
  }),
);

async function downloadImage(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: { "User-Agent": "ConceptIdeationPrototype/0.1" },
    signal: AbortSignal.timeout(30_000),
  });
  const type = res.headers.get("content-type") ?? "";
  if (!res.ok || !/^image\/(png|jpe?g|webp|gif)/.test(type)) throw new Error(`could not download reference image (${res.status} ${type})`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > 15 * 1024 * 1024) throw new Error("reference image too large");
  const path = join(UPLOADS, `ref-${randomUUID()}.${extFor(type)}`);
  writeFileSync(path, buf);
  return path;
}

// model_2 generate — P1 (instruction), P2 (instruction + caption), P7 (description + next-scene instruction)
app.post(
  "/api/brainstorm",
  route(async (req) => {
    const b = z
      .object({
        designInstruction: z.string().trim().min(3).max(2000),
        creativeScores: scores,
        imageCaption: z.string().max(3000).optional(),
        baseDescription: z.string().max(3000).optional(),
      })
      .parse(req.body);
    return { descriptions: await brainstormDescriptions(b) };
  }),
);

// model_3 extract — descriptions* → keywords*
app.post(
  "/api/keywords",
  route(async (req) => {
    const b = z.object({ descriptions: z.array(z.string().min(1).max(3000)).min(1).max(10) }).parse(req.body);
    return { keywords: await extractKeywords(b.descriptions) };
  }),
);

// model_4 generate — description (+ keywords) → image
app.post(
  "/api/image",
  route(async (req) => {
    const b = z
      .object({ description: z.string().min(1).max(3000), keywords: KeywordsSchema.optional() })
      .parse(req.body);
    const svg = await generateImage(b.description, b.keywords);
    const name = `${randomUUID()}.svg`;
    writeFileSync(join(IMAGES, name), svg);
    return { imageUrl: `/files/images/${name}` };
  }),
);

// tool execute — keyword image search, batches of 50
app.get(
  "/api/search",
  route(async (req) => {
    const q = z
      .object({ q: z.string().trim().min(1).max(200), offset: z.coerce.number().int().min(0).default(0) })
      .parse(req.query);
    return searchImages(q.q, q.offset);
  }),
);

// model_5 modify — combine with reference
app.post(
  "/api/combine",
  route(async (req) => {
    const b = z
      .object({
        ideaDescription: z.string().min(1).max(3000),
        searchKeyword: z.string().min(1).max(200),
        referenceCaption: z.string().min(1).max(3000),
        creativeScores: scores,
      })
      .parse(req.body);
    return { descriptions: await combineDescriptions(b) };
  }),
);

// model_6 modify — refine by instruction
app.post(
  "/api/refine",
  route(async (req) => {
    const b = z
      .object({
        ideaDescription: z.string().min(1).max(3000),
        refinementInstruction: z.string().trim().min(2).max(2000),
        creativeScores: scores,
      })
      .parse(req.body);
    return { descriptions: await refineDescriptions(b) };
  }),
);

if (process.env.NODE_ENV === "production") {
  const dist = resolve("dist");
  app.use(express.static(dist));
  app.get("*", (_req, res) => res.sendFile(join(dist, "index.html")));
}

const PORT = Number(process.env.PORT ?? 8787);
app.listen(PORT, () => console.log(`server on http://localhost:${PORT}`));
