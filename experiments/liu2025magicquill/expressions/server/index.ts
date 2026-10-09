import express, { type Request, type Response } from "express";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { extractEdges, guessPrompt, modifyImage } from "./steps.js";

const app = express();
app.use(express.json({ limit: "25mb" }));

function route<T, R>(fn: (body: T) => Promise<R>) {
  return async (req: Request, res: Response) => {
    const t0 = Date.now();
    try {
      const out = await fn(req.body as T);
      console.log(`${req.path} ok in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
      res.json(out);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error(`${req.path} failed: ${msg}`);
      res.status(500).json({ error: msg });
    }
  };
}

app.post("/api/guess-prompt", route(guessPrompt)); // model_1 generate~
app.post("/api/edges", route(extractEdges)); // model_2 extract
app.post("/api/modify", route(modifyImage)); // model_3 modify~

const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "dist");
if (existsSync(dist)) app.use(express.static(dist));

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
