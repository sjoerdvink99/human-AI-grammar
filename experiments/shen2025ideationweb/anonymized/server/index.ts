import express from "express";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import { callModel } from "./llm";
import {
  SYSTEM_MODEL_1,
  SYSTEM_MODEL_2,
  childrenJsonSchema,
  composeChildrenPrompt,
  composeExpandPrompt,
  composeInitialPrompt,
  composeVectorPrompt,
  expansionJsonSchema,
  ideaListJsonSchema,
  vectorsJsonSchema,
} from "./prompts";
import {
  ChildrenRecordSchema,
  EXPAND_STRATEGIES,
  ExpansionRecordSchema,
  IdeaListSchema,
  VectorsSchema,
  type IdeaGraph,
} from "../shared/types";

const app = express();
app.use(express.json({ limit: "2mb" }));

const GraphSchema = z.object({ nodes: z.array(z.any()), edges: z.array(z.any()) }) as unknown as z.ZodType<IdeaGraph>;

function route<B>(path: string, body: z.ZodType<B>, handler: (b: B) => Promise<unknown>) {
  app.post(path, async (req, res) => {
    const parsed = body.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Bad request" });
    try {
      res.json(await handler(parsed.data));
    } catch (e) {
      console.error(path, e);
      res.status(502).json({ error: e instanceof Error ? e.message : String(e) });
    }
  });
}

// Process 1: r1 → [tool_1 compose] r2 → [model_1 generate]~ r3*
route("/api/generate", z.object({ topic: z.string().trim().min(2).max(500) }), async ({ topic }) => {
  const prompt = composeInitialPrompt(topic);
  const output = await callModel({ role: "model_1", system: SYSTEM_MODEL_1, prompt, jsonSchema: ideaListJsonSchema, validate: IdeaListSchema });
  return { prompt, output: output.ideas };
});

// Process 2: r4 + r1 + r5 → [tool_1 compose] r6 → [model_1 generate]~ r7
route(
  "/api/expand",
  z.object({ graph: GraphSchema, topic: z.string().min(1), strategy: z.enum(EXPAND_STRATEGIES) }),
  async ({ graph, topic, strategy }) => {
    const prompt = composeExpandPrompt(graph, topic, strategy);
    const output = await callModel({ role: "model_1", system: SYSTEM_MODEL_1, prompt, jsonSchema: expansionJsonSchema, validate: ExpansionRecordSchema });
    return { prompt, output };
  },
);

// Process 4: r4 + r10 + r11 → [tool_1 compose] r12 → [model_1 generate]~ r13
route(
  "/api/children",
  z.object({ graph: GraphSchema, selection: z.object({ nodeIds: z.array(z.string()).min(1) }), count: z.number().int().min(1).max(8) }),
  async ({ graph, selection, count }) => {
    const parentId = selection.nodeIds[0];
    const prompt = composeChildrenPrompt(graph, parentId, count);
    const out = await callModel({ role: "model_1", system: SYSTEM_MODEL_1, prompt, jsonSchema: childrenJsonSchema(count), validate: ChildrenRecordSchema });
    return { prompt, output: { parentId, children: out.children.slice(0, count) } };
  },
);

// Process 5: r16 + r14 → [model_2 translate] r17*
route(
  "/api/vectors",
  z.object({ selectedText: z.string().min(1).max(600), newText: z.string().min(1).max(600) }),
  async ({ selectedText, newText }) => {
    const prompt = composeVectorPrompt(selectedText, newText);
    const output = await callModel({ role: "model_2", system: SYSTEM_MODEL_2, prompt, jsonSchema: vectorsJsonSchema, validate: VectorsSchema });
    return { prompt, output };
  },
);

const dist = resolve(import.meta.dirname ?? ".", "../dist");
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(resolve(dist, "index.html")));
}

const port = Number(process.env.PORT || 8787);
app.listen(port, () => console.log(`Idea map server on http://localhost:${port}`));
