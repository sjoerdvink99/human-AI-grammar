import express, { type Request, type Response } from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { DragRequest, GenerateRequest, InpaintRequest, RefineRequest } from "../src/domain/types.ts";
import { dragEdit, generateInitialScheme, inpaintRegion, refineRegions } from "./steps.ts";

const app = express();
app.use(express.json({ limit: "8mb" }));

function route<T>(fn: (body: T) => Promise<unknown>, check: (b: T) => string | null) {
  return async (req: Request, res: Response) => {
    const problem = check(req.body as T);
    if (problem) return res.status(400).json({ error: problem });
    try {
      res.json(await fn(req.body as T));
    } catch (e) {
      console.error(e);
      res.status(502).json({ error: e instanceof Error ? e.message : String(e) });
    }
  };
}

// process 1 — model_1 generate~
app.post("/api/generate", route<GenerateRequest>(
  async (b) => ({ svg: await generateInitialScheme(b) }),
  (b) => (!b?.styledPrompt || !Array.isArray(b.layoutMap) || !b.colorMasks?.length ? "styledPrompt, layoutMap and at least one colour mask are required" : null),
));

// process 1 — model_2 modify~ (candidate_schemes*)
app.post("/api/refine", route<RefineRequest>(
  async (b) => ({ svgs: await refineRegions(b) }),
  (b) => (!b?.initialScheme || !Array.isArray(b.localPrompts) ? "initialScheme and localPrompts are required" : null),
));

// process 2 — model_2 modify~ (inpaint)
app.post("/api/inpaint", route<InpaintRequest>(
  async (b) => ({ svg: await inpaintRegion(b) }),
  (b) => (!b?.scheme || !b.maskedRegion?.stamps?.length || !b.localEdit?.trim() ? "scheme, a painted region and an edit instruction are required" : null),
));

// process 3 — model_3 modify~ (drag)
app.post("/api/drag", route<DragRequest>(
  async (b) => ({ svg: await dragEdit(b) }),
  (b) => (!b?.scheme || !b.anchors?.length || b.anchors.length !== b.displacements?.length ? "scheme and matching anchors/displacements are required" : null),
));

if (process.env.NODE_ENV === "production") {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist");
  app.use(express.static(dist));
  app.get("*", (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
