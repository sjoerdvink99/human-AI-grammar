// Prompt construction backend: each route = [tool compose] + [model op]~ + validation.
import express, { type Request, type Response } from "express";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { callModel } from "./model";
import * as P from "./prompts";
import * as V from "./validate";
import { ancestors, outlineToText } from "../src/shared/outline";
import { draftToPlainText } from "../src/shared/draft";
import type { DiscussionPoint, Draft, DraftRequestItem, Fallacy, Outline } from "../src/shared/types";

const app = express();
app.use(express.json({ limit: "2mb" }));

/** Call the model and validate; on invalid output, retry once with a reminder. */
async function ask<T>(prompt: string, parse: (raw: unknown) => T): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const p = attempt === 0 ? prompt : `${prompt}\n\nYour previous reply was invalid (${(lastErr as Error).message}). Reply with valid JSON only.`;
    const reply = await callModel(p);
    try {
      return parse(V.extractJson(reply));
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

function route(path: string, handler: (body: any) => Promise<unknown>) {
  app.post(path, async (req: Request, res: Response) => {
    const t0 = Date.now();
    try {
      const result = await handler(req.body ?? {});
      console.log(`${path} ok ${Date.now() - t0}ms`);
      res.json(result);
    } catch (e) {
      console.error(`${path} failed:`, (e as Error).message);
      res.status(e instanceof V.ValidationError ? 422 : 500).json({ error: (e as Error).message });
    }
  });
}

const req = (v: unknown, name: string): string => {
  if (typeof v !== "string" || !v.trim()) throw new V.ValidationError(`missing ${name}`);
  return v;
};

function nodeCtx(outline: Outline, draft: Draft, nodeId: string) {
  const node = outline?.nodes?.[nodeId];
  if (!node) throw new V.ValidationError("unknown node");
  return {
    node,
    outlineText: outlineToText(outline),
    draftText: draftToPlainText(draft ?? { blocks: {} }, outline),
    block: draft?.blocks?.[nodeId]?.text ?? node.text,
    anc: ancestors(outline, nodeId).map((a) => ({ text: a.text, kind: a.kind })),
  };
}

// Process 1 — aspects_1
route("/api/aspects", async ({ text, argument }) => ({
  aspects: await ask(P.aspectPrompt(text ?? "", req(argument, "argument")), (r) => V.stringList(r, "aspects", 2, 6)),
}));

// Process 1 — discussion_points_1 (one prompt per selected aspect)
route("/api/discussion-points", async ({ text, argument, aspects }) => {
  const list: string[] = Array.isArray(aspects) ? aspects : [];
  if (!list.length) throw new V.ValidationError("select at least one aspect");
  const groups = await Promise.all(
    list.map((a) => ask(P.discussionPrompt(text ?? "", req(argument, "argument"), a), (r) => V.discussionPoints(r, a))),
  );
  return { points: groups.flat() as DiscussionPoint[] };
});

// Process 6 — elaboration_aspects_1
route("/api/elaborate-aspects", async ({ outline, draft, nodeId }) => {
  const c = nodeCtx(outline, draft, nodeId);
  return { aspects: await ask(P.elaborationPrompt(c.outlineText, c.draftText, c.node.text, c.anc), (r) => V.stringList(r, "aspects", 2, 6)) };
});

// Process 6 — elaboration_discussion_points_1
route("/api/elaborate-points", async ({ outline, draft, nodeId, aspects }) => {
  const c = nodeCtx(outline, draft, nodeId);
  const list: string[] = Array.isArray(aspects) ? aspects : [];
  if (!list.length) throw new V.ValidationError("select at least one aspect");
  const groups = await Promise.all(
    list.map((a) => ask(P.elaborationDiscussionPrompt(c.outlineText, c.draftText, c.node.text, a), (r) => V.discussionPoints(r, a))),
  );
  return { points: groups.flat() };
});

// Processes 4, 5, 7, 9, 10 — component drafts, one prompt per component, in parallel
route("/api/drafts", async ({ items }) => {
  const list: DraftRequestItem[] = Array.isArray(items) ? items : [];
  const settled = await Promise.allSettled(list.map((it) => ask(P.draftPrompt(it), (r) => V.paragraph(r, "text"))));
  return {
    blocks: settled.map((s, i) =>
      s.status === "fulfilled" ? { nodeId: list[i].nodeId, text: s.value } : { nodeId: list[i].nodeId, error: (s.reason as Error).message },
    ),
  };
});

// Process 7 — counterarguments_1
route("/api/counterarguments", async ({ outline, draft, nodeId }) => {
  const c = nodeCtx(outline, draft, nodeId);
  return { counterarguments: await ask(P.counterargumentPrompt(c.outlineText, c.draftText, c.node.text, c.block), (r) => V.stringList(r, "counterarguments", 1, 5)) };
});

// Process 9 — evidence_suggestions_1
route("/api/evidence", async ({ outline, draft, nodeId }) => {
  const c = nodeCtx(outline, draft, nodeId);
  return { evidence: await ask(P.evidencePrompt(c.outlineText, c.draftText, c.node.text, c.block), V.evidence) };
});

// Process 8 — logical_fallacies_1 ([model evaluate])
route("/api/fallacies", async ({ draftText, block }) => ({
  fallacies: await ask(P.fallacyPrompt(draftText ?? "", req(block, "block")), V.fallacies),
}));

// Process 8 — fallacy_revisions_1 ([model modify])
route("/api/fallacy-revisions", async ({ draftText, block, fallacies }) => {
  const sel: Fallacy[] = Array.isArray(fallacies) ? fallacies : [];
  if (!sel.length) throw new V.ValidationError("select at least one weakness");
  return { revisions: await ask(P.fallacyRevisionPrompt(draftText ?? "", req(block, "block"), sel), (r) => V.stringList(r, "revisions", 1, 4)) };
});

// Process 10 — replacement_topics_1
route("/api/replacement-topics", async ({ outline, draft, nodeId }) => {
  const c = nodeCtx(outline, draft, nodeId);
  return { topics: await ask(P.dependencyPrompt(c.outlineText, c.draftText, c.node.text, c.anc), (r) => V.stringList(r, "topics", 1, 5)) };
});

// Process 12 — alternative_drafts_1
route("/api/alternatives", async ({ outline, draft, nodeId }) => {
  const c = nodeCtx(outline, draft, nodeId);
  return { alternatives: await ask(P.alternativePrompt(c.node.text, c.anc, c.block), (r) => V.stringList(r, "alternatives", 1, 4)) };
});

// Process 13 — refinement_block_n ([model modify])
route("/api/refine", async ({ block, instruction, history }) => ({
  text: await ask(P.refinementPrompt(req(block, "block"), req(instruction, "instruction"), Array.isArray(history) ? history : []), (r) => V.paragraph(r)),
}));

const dist = join(process.cwd(), "dist");
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get("*", (_req, res) => res.sendFile(join(dist, "index.html")));
}

const PORT = Number(process.env.PORT || 8787);
app.listen(PORT, () => console.log(`System X API on http://localhost:${PORT}`));
