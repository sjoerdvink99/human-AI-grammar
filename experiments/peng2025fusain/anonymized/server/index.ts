import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { matchImages, proxyImage } from "./search.js";
import { generateFromMaps, generateFromPrompt, modifyRegion } from "./prompts.js";
import { SvgValidationError } from "./svg.js";

const app = express();
app.use(express.json({ limit: "30mb" }));

const isPng = (v: unknown): v is string => typeof v === "string" && v.startsWith("data:image/png;base64,");

// P1 tool_3 match
app.get("/api/search", async (req, res) => {
  const q = String(req.query.q ?? "");
  const page = Math.max(1, Math.min(20, Number(req.query.page ?? 1) || 1));
  res.json(await matchImages(q, page));
});

app.get("/api/image/:key", async (req, res) => {
  try {
    const img = await proxyImage(req.params.key);
    if (!img) return res.status(404).end();
    res.setHeader("Content-Type", img.type);
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.send(img.body);
  } catch {
    res.status(502).end();
  }
});

// P7 and P9 model generate~
app.post("/api/render", async (req, res) => {
  const b = req.body ?? {};
  try {
    if (b.mode === "maps") {
      if (![b.r3, b.r12, b.r13, b.r14, b.r15].every(isPng)) return res.status(400).json({ error: "r3, r12–r15 must be PNG data URLs" });
      return res.json(await generateFromMaps(b));
    }
    if (b.mode === "prompt") {
      if (![b.r3, b.r13, b.r14].every(isPng)) return res.status(400).json({ error: "r3, r13, r14 must be PNG data URLs" });
      if (typeof b.r11 !== "string" || !b.r11.trim()) return res.status(400).json({ error: "r11 prompt is empty" });
      return res.json(await generateFromPrompt(b));
    }
    res.status(400).json({ error: "unknown mode" });
  } catch (e) {
    fail(res, e);
  }
});

// P8 model modify~
app.post("/api/render-region", async (req, res) => {
  const b = req.body ?? {};
  const rect = b.r18?.rect;
  const okRect =
    rect && [rect.x, rect.y, rect.w, rect.h].every((n: unknown) => typeof n === "number" && Number.isFinite(n)) && rect.w >= 8 && rect.h >= 8;
  if (!isPng(b.r3) || !isPng(b.r18?.mask) || !okRect) return res.status(400).json({ error: "need r3 and r18 {rect, mask}" });
  try {
    res.json(await modifyRegion(b));
  } catch (e) {
    fail(res, e);
  }
});

function fail(res: express.Response, e: unknown) {
  const msg = e instanceof Error ? e.message : String(e);
  res.status(e instanceof SvgValidationError ? 422 : 500).json({ error: msg });
}

if (process.env.NODE_ENV === "production") {
  const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "dist");
  app.use(express.static(dist));
  app.use((_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
