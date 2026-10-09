import express, { type Request, type Response } from "express";
import path from "node:path";
import { existsSync } from "node:fs";
import { z } from "zod";
import {
  Box, Brief, Concept, ConceptFeedback, CopyRequest, Layout, StyleSpec, FORMATS,
} from "../shared/schemas.ts";
import * as steps from "./steps.ts";
import { selectTopTexts } from "./tools.ts";

const app = express();
app.use(express.json({ limit: "40mb" }));

const DataUrl = z.string().startsWith("data:image/");

function route<S extends z.ZodTypeAny>(url: string, schema: S, fn: (body: z.infer<S>) => Promise<unknown>) {
  app.post(url, async (req: Request, res: Response) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.message });
    const t0 = Date.now();
    try {
      const result = await fn(parsed.data);
      console.log(`${url} ok in ${Date.now() - t0} ms`);
      res.json(result);
    } catch (e) {
      console.error(`${url} failed`, e);
      res.status(500).json({ error: e instanceof Error ? e.message : String(e) });
    }
  });
}

// P1.2 model_1 extract
route("/api/extract-product", z.object({ sourceImage: DataUrl, width: z.number(), height: z.number(), region: Box }), steps.extractProduct);

// P1.4 + P1.5 (and P2.2 + P2.3 when feedback is given): model_2 generate, then model_2 select
route("/api/concepts/generate",
  z.object({ productCutout: DataUrl, brief: Brief, currentConcept: Concept.optional(), feedback: ConceptFeedback.optional() }),
  async (b) => ({ concepts: await steps.generateConcepts(b) }));
route("/api/concepts/shortlist",
  z.object({ productCutout: DataUrl, brief: Brief, concepts: z.array(Concept), feedback: ConceptFeedback.optional() }),
  async (b) => ({ shortlist: await steps.shortlistConcepts(b) }));

// P1.8–P1.12 copy steps
const CopyCtx = z.object({ brief: Brief, concept: Concept, copyRequest: CopyRequest });
route("/api/copy/headlines", CopyCtx, async (b) => ({ headlines: await steps.generateHeadlines(b) }));
route("/api/copy/score", CopyCtx.extend({ headlines: z.array(z.string()).min(1) }), async (b) => ({ scores: await steps.scoreHeadlines(b) }));
route("/api/copy/select-top", z.object({ headlines: z.array(z.string()), scores: z.array(z.number()) }),
  async (b) => ({ topHeadlines: selectTopTexts(b.headlines, b.scores, 5) }));
route("/api/copy/keywords", CopyCtx.extend({ topHeadlines: z.array(z.string()).min(1) }), async (b) => ({ keywords: await steps.extractKeywords(b) }));
route("/api/copy/expand", CopyCtx.extend({ topHeadlines: z.array(z.string()), keywords: z.array(z.string()).min(1) }),
  async (b) => ({ lines: await steps.expandKeywords(b) }));
// P3.2
route("/api/copy/polish", z.object({ headline: z.string(), copyLines: z.array(z.string().min(1)).min(1), copyRequest: CopyRequest }),
  async (b) => ({ lines: await steps.polishCopy(b) }));

// P1.14
route("/api/layout", z.object({ productCutout: DataUrl, productAspect: z.number().positive(), format: z.enum(FORMATS), headline: z.string(), copyLines: z.array(z.string()) }),
  steps.generateLayout);
// P1.18
route("/api/background/prompt", z.object({ productCutout: DataUrl, headline: z.string(), copyLines: z.array(z.string()), layout: Layout, sketch: DataUrl, styleSpec: StyleSpec }),
  async (b) => ({ prompt: await steps.composeBackgroundPrompt(b) }));
// P1.19 + P1.20 / P4.2 + P4.3
route("/api/background/generate", z.object({ productCutout: DataUrl, layout: Layout, sketch: DataUrl, bgPrompt: z.string().min(5), format: z.enum(FORMATS), count: z.number().int().optional() }),
  steps.generateBackgrounds);
// P1.22
route("/api/background/harmonize", z.object({ productCutout: DataUrl, background: z.string(), layout: Layout, format: z.enum(FORMATS) }),
  async (b) => ({ svg: await steps.harmonizeBackground(b) }));

const dist = path.resolve("dist");
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const port = Number(process.env.PORT || 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
