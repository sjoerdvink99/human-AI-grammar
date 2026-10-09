// HTTP API: model steps (model_1, model_2) and the library tool (tool_4). Other tools run in the browser.
import express from "express";
import path from "node:path";
import { existsSync } from "node:fs";
import { generateImages, imageTo3D } from "./model.ts";
import { download, libraryProvider, search } from "./library.ts";
import { CATALOG } from "./catalog.ts";
import { modelThumbnailSvg } from "../shared/thumbnail.ts";

const app = express();
app.use(express.json({ limit: "15mb" }));

const wrap =
  (fn: (req: express.Request, res: express.Response) => Promise<unknown>) =>
  (req: express.Request, res: express.Response) =>
    fn(req, res).catch((e: Error) => {
      console.error(e);
      res.status(500).json({ error: e.message });
    });

app.get("/api/config", (_req, res) => res.json({ libraryProvider: libraryProvider() }));

// [model_1 generate]~ : augmented_prompt -> images*
app.post("/api/images", wrap(async (req, res) => {
  const augmentedPrompt = String(req.body?.augmentedPrompt ?? "").trim();
  if (!augmentedPrompt) return res.status(400).json({ error: "augmentedPrompt is required" });
  res.json({ images: await generateImages(augmentedPrompt) });
}));

// [model_2 generate]~ : image_2 -> generated_model
app.post("/api/model3d", wrap(async (req, res) => {
  const png = String(req.body?.png ?? "").replace(/^data:image\/png;base64,/, "");
  if (!png) return res.status(400).json({ error: "png is required" });
  res.json({ model: await imageTo3D(png, String(req.body?.hint ?? "")) });
}));

// [tool_4 execute] : search_query -> thumbnails*
app.get("/api/search", wrap(async (req, res) => {
  res.json({ hits: await search(String(req.query.q ?? "")) });
}));

app.get("/api/library/local/:id/thumbnail.svg", (req, res) => {
  const e = CATALOG.find((c) => c.id === req.params.id);
  if (!e) return res.status(404).end();
  res.type("image/svg+xml").send(modelThumbnailSvg(e.model));
});

// [tool_4 execute] : thumbnail -> retrieved_model
app.get("/api/library/:provider/:id", wrap(async (req, res) => {
  res.json({ asset: await download(String(req.params.provider), String(req.params.id)) });
}));

const dist = path.resolve("dist");
if (process.env.NODE_ENV === "production" && existsSync(dist)) {
  app.use(express.static(dist));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X API on http://localhost:${port} (library: ${libraryProvider()})`));
