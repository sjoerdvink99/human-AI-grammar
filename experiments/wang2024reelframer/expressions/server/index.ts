import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  extractNewsInformation,
  generateImage,
  generatePremise,
  generateScript,
  generateShots,
  generateVisualDetails,
  matchSpans,
} from "./steps";

const app = express();
app.use(express.json({ limit: "10mb" }));

type Handler = (body: any) => Promise<unknown>;
const route = (p: string, h: Handler) =>
  app.post(p, async (req, res) => {
    const t0 = Date.now();
    try {
      const result = await h(req.body);
      console.log(`${p} ok ${Date.now() - t0}ms`);
      res.json({ ok: true, result });
    } catch (e) {
      console.error(`${p} failed`, e);
      res.status(500).json({ ok: false, error: e instanceof Error ? e.message : String(e) });
    }
  });

route("/api/extract", (b) => extractNewsInformation(b.article)); // P1.1
route("/api/premise", (b) => generatePremise(b.article, b.framing)); // P1.3
route("/api/script", (b) => generateScript(b.script_prompt)); // P1.6
route("/api/match", (b) => matchSpans(b.premise, b.script)); // P1.7 / P1.10
route("/api/visual-details", (b) => generateVisualDetails(b.premise, b.script)); // P2.1
route("/api/image", (b) => generateImage(b.image_prompt)); // P2.3 / P2.6 / P3.3
route("/api/shots", (b) => generateShots(b.script, b.visual_details, b.character_images ?? [], b.background_images ?? [])); // P3.1

const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist");
app.use(express.static(dist));
app.get(/^\/(?!api).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
