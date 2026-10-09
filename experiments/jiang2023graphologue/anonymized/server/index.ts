import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { callModelJson } from "./model";
import {
  SYSTEM, composeExpandPrompt, composeFollowUpPrompt, composeFormalizePrompt, composeGeneratePrompt,
  composeMorePrompt, composeRepairPrompt, composeSecondOpinionPrompt,
} from "./prompts";
import { extractParagraph } from "../src/shared/extract";
import { parseFacts } from "../src/shared/formal";
import { FOLLOW_UP_KINDS, MORE_KINDS } from "../src/shared/defaults";

const app = express();
app.use(express.json({ limit: "2mb" }));

// ---- output validation for generative steps ----
function annotatedParagraph(v: unknown): string {
  if (typeof v !== "string" || !v.trim()) throw new Error("paragraph must be a non-empty string");
  if (extractParagraph(v, 0).entities.length === 0) throw new Error("paragraph has no [text ($N1)] entity annotations");
  return v.trim();
}
const oneParagraph = (v: unknown) => annotatedParagraph((v as { paragraph?: unknown })?.paragraph);
const manyParagraphs = (v: unknown) => {
  const ps = (v as { paragraphs?: unknown })?.paragraphs;
  if (!Array.isArray(ps) || ps.length === 0) throw new Error("paragraphs must be a non-empty array");
  return ps.map(annotatedParagraph);
};

async function pool<T, R>(items: T[], limit: number, fn: (t: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); }
  }));
  return out;
}

const route = (fn: (body: any) => Promise<unknown>) => async (req: express.Request, res: express.Response) => {
  try { res.json(await fn(req.body)); } catch (e) {
    console.error(e);
    res.status(500).json({ error: (e as Error).message });
  }
};

// Process 1: [tool compose] r1+r2 -> r3, [model generate]~ r3 -> r4*
app.post("/api/generate", route(async ({ question, instructions }) => {
  if (!question?.trim()) throw new Error("question is required");
  const prompt = composeGeneratePrompt(question, instructions);
  const paragraphs = await callModelJson(prompt, manyParagraphs, SYSTEM);
  return { prompt, paragraphs };
}));

// Process 2: [tool compose] r9* -> r10*, [model modify]~ r10* -> r11*
app.post("/api/repair", route(async ({ items, knownEntities }) => {
  const results = await pool(items as { index: number; annotated: string; errors: string[] }[], 3, async (it) => {
    const prompt = composeRepairPrompt(it.annotated, it.errors, knownEntities ?? []);
    try {
      return { index: it.index, prompt, annotated: await callModelJson(prompt, oneParagraph, SYSTEM) };
    } catch (e) {
      return { index: it.index, prompt, error: (e as Error).message };
    }
  });
  return { results };
}));

// Process 3: [tool compose] r4* -> r12*, [model generate]~ r12* -> r13*
app.post("/api/second-opinion", route(async ({ question, paragraphs }) => {
  const results = await pool(paragraphs as string[], 3, async (p) => {
    const prompt = composeSecondOpinionPrompt(question ?? "", p);
    try { return { prompt, annotated: await callModelJson(prompt, oneParagraph, SYSTEM) }; }
    catch (e) { return { prompt, error: (e as Error).message }; }
  });
  return { results };
}));

// Process 4: [tool compose] r5* -> r18*, [model translate]~ r18* -> r19*
app.post("/api/formalize", route(async ({ plains }) => {
  const validate = (v: unknown) => {
    const code = (v as { code?: unknown })?.code;
    if (typeof code !== "string") throw new Error("code must be a string");
    const { facts, errors } = parseFacts(code);
    if (facts.length === 0) throw new Error(`no parseable facts${errors.length ? `: ${errors[0]}` : ""}`);
    return code.trim();
  };
  const results = await pool(plains as string[], 3, async (p) => {
    const prompt = composeFormalizePrompt(p);
    try { return { prompt, code: await callModelJson(prompt, validate, SYSTEM) }; }
    catch (e) { return { prompt, error: (e as Error).message }; }
  });
  return { results };
}));

// Process 5: [tool compose] r4*+r21+r22 -> r23, [model generate]~ r23 -> r24
app.post("/api/followup", route(async ({ question, paragraphs, selection, kind, nextEntity, knownEntities }) => {
  if (!(kind in FOLLOW_UP_KINDS)) throw new Error("unknown follow-up kind");
  const prompt = composeFollowUpPrompt(question, paragraphs, selection, kind, nextEntity, knownEntities);
  return { prompt, paragraph: await callModelJson(prompt, oneParagraph, SYSTEM) };
}));

// Process 6: [tool compose] r25 -> r26, [model expand]~ r26 -> r27
app.post("/api/expand", route(async ({ question, paragraph, nextEntity }) => {
  const prompt = composeExpandPrompt(question, paragraph, nextEntity);
  return { prompt, paragraphs: await callModelJson(prompt, manyParagraphs, SYSTEM) };
}));

// Process 7: [tool compose] r1+r4*+r28 -> r29, [model generate]~ r29 -> r30
app.post("/api/more", route(async ({ question, paragraphs, kind, nextEntity, knownEntities }) => {
  if (!(kind in MORE_KINDS)) throw new Error("unknown kind");
  const prompt = composeMorePrompt(question, paragraphs, kind, nextEntity, knownEntities);
  return { prompt, paragraphs: await callModelJson(prompt, manyParagraphs, SYSTEM) };
}));

if (process.env.NODE_ENV === "production") {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist");
  app.use(express.static(dist));
  app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
