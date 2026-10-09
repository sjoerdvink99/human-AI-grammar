import express, { type Request, type Response } from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { z } from "zod";
import { FIXED_PERSONAS, SEEDS } from "./data.ts";
import { ModelError } from "./llm.ts";
import * as ops from "./operations.ts";
import {
  GeneratePersonaReq,
  JudgeReq,
  MutateBatchReq,
  MutateReq,
  RespondReq,
  ScorePersonasReq,
  SuggestReq,
} from "../shared/schemas.ts";

const app = express();
app.use(express.json({ limit: "1mb" }));

function route<S extends z.ZodTypeAny>(schema: S, handler: (body: z.infer<S>) => Promise<unknown> | unknown) {
  return async (req: Request, res: Response) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") });
    try {
      res.json(await handler(parsed.data));
    } catch (e) {
      const status = e instanceof ModelError ? 502 : 500;
      console.error(e);
      res.status(status).json({ error: (e as Error).message });
    }
  };
}

app.get("/api/library", (_req, res) => res.json({ seeds: SEEDS, personas: FIXED_PERSONAS }));

// P1/P2 [model_1 modify]~
app.post("/api/mutate", route(MutateReq, async (b) => ({ mutation: await ops.mutate(b.seed, b.persona, b.settings) })));
// P3 [model_1 modify]~
app.post("/api/mutate/batch", route(MutateBatchReq, async (b) => ({ mutations: await ops.mutateBatch(b.persona, b.settings, b.seeds) })));
// P1/P2/P4/P5 [model_3 generate]~
app.post("/api/respond", route(RespondReq, async (b) => ({ response: await ops.respond(b.prompt) })));
// P1/P2 [model_2 evaluate]
app.post("/api/judge", route(JudgeReq, (b) => ops.judge(b.prompt, b.response)));
// P2 [model_1 generate]~
app.post("/api/persona/generate", route(GeneratePersonaReq, async (b) => ({ candidate: await ops.generatePersona(b.seed, b.current, b.personaType) })));
// P2 [model_2 evaluate] followed by [tool select]
app.post(
  "/api/persona/score",
  route(ScorePersonasReq, async (b) => {
    const scores = await ops.scorePersonas(b.seed, b.current, b.candidate);
    return { scores, selected: ops.selectPersona(b.current, b.candidate, scores) };
  }),
);
// P5 [model_4 generate]~
app.post("/api/suggest", route(SuggestReq, async (b) => ({ suggestions: await ops.suggestMutations(b.persona, b.mutation, b.count) })));

if (process.env.NODE_ENV === "production") {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist");
  app.use(express.static(dist));
  app.get(/^(?!\/api\/).*/,(_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
