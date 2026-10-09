import express, { type Request, type Response } from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import {
  AspectsReq,
  DiscussionPointsReq,
  DraftBlocksReq,
  FallaciesOut,
  FallacyRevisionsReq,
  FocusReq,
  ListOut,
  ParagraphOut,
  PointsOut,
  RefineReq,
  ReplacementTopicsReq,
} from "../shared/api.ts";
import type { Outline } from "../shared/outline.ts";
import { callModel, mapLimit } from "./model.ts";
import * as P from "./prompts.ts";

const app = express();
app.use(express.json({ limit: "2mb" }));

function route<S extends z.ZodTypeAny>(url: string, reqSchema: S, handler: (body: z.infer<S>) => Promise<unknown>) {
  app.post(url, async (req: Request, res: Response) => {
    const parsed = reqSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.message });
    try {
      res.json(await handler(parsed.data));
    } catch (e) {
      console.error(url, e);
      res.status(502).json({ error: (e as Error).message });
    }
  });
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
function dedupe(items: string[]): string[] {
  const seen = new Set<string>();
  return items.filter((i) => {
    const k = norm(i);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

async function list(op: string, system: string, prompt: string): Promise<{ items: string[] }> {
  const out = await callModel({ op, system, prompt, schema: ListOut });
  return { items: dedupe(out.items) };
}

// P1 [model generate]~ aspects_1*
route("/api/aspects", AspectsReq, (b) => list("generate aspects", P.SYSTEM.ideation, P.aspectPrompt(b.text, b.argument)));

// P1 / P6 [model generate]~ discussion_points_1* — one model call per selected aspect
route("/api/discussion-points", DiscussionPointsReq, async (b) => {
  const results = await mapLimit(b.aspects, 5, async (aspect) => {
    const out = await callModel({
      op: "generate discussion points",
      system: P.SYSTEM.ideation,
      prompt: P.discussionPrompt(b.argument, aspect, { text: b.text, draft: b.draft }),
      schema: PointsOut,
    });
    return { aspect, points: dedupe(out.points) };
  });
  return { results };
});

// P6 [model generate]~ elaboration_aspects_1*
route("/api/elaboration-aspects", FocusReq, (b) =>
  list("generate elaboration aspects", P.SYSTEM.ideation, P.elaborationPrompt(b.draft, b.focus)),
);

// P7 [model generate]~ counterarguments_1*
route("/api/counterarguments", FocusReq, (b) =>
  list("generate counterarguments", P.SYSTEM.ideation, P.counterargumentPrompt(b.draft, b.focus)),
);

// P9 [model generate]~ evidence_suggestions_1*
route("/api/evidence", FocusReq, (b) => list("generate evidence", P.SYSTEM.ideation, P.evidencePrompt(b.draft, b.focus)));

// P8 [model evaluate]~ logical_fallacies_1* — quotes must come from the focus; others are dropped
route("/api/fallacies", FocusReq, async (b) => {
  const out = await callModel({ op: "evaluate fallacies", system: P.SYSTEM.critic, prompt: P.fallacyPrompt(b.draft, b.focus), schema: FallaciesOut });
  const focus = norm(b.focus);
  const fallacies = out.fallacies
    .map((f) => ({ ...f, quote: f.quote.replace(/^["“]|["”]$/g, "") }))
    .filter((f) => f.quote === "" || focus.includes(norm(f.quote)));
  return { fallacies };
});

// P8 [model modify]~ fallacy_revisions_1*
route("/api/fallacy-revisions", FallacyRevisionsReq, (b) =>
  list("modify fallacies", P.SYSTEM.editor, P.fallacyRevisionPrompt(b.draft, b.focus, b.fallacies)),
);

// P12 [model generate]~ alternative_drafts_1*
route("/api/alternatives", FocusReq, (b) => list("generate alternatives", P.SYSTEM.editor, P.alternativePrompt(b.draft, b.focus)));

// P13 [model modify]~ refinement_block_1 (new version)
route("/api/refine", RefineReq, async (b) => {
  const out = await callModel({
    op: "modify refinement",
    system: P.SYSTEM.editor,
    prompt: P.refinementPrompt(b.draft, b.block, b.focus, b.instruction),
    schema: ParagraphOut,
  });
  return { text: out.paragraph };
});

// P10 [model generate]~ replacement_topics_1*
route("/api/replacement-topics", ReplacementTopicsReq, (b) =>
  list("generate replacement topics", P.SYSTEM.ideation, P.dependencyPrompt(b.outline as Outline, b.parentId, b.previousParentText, b.nodeId)),
);

// P4/P5/P7/P9/P10 [model generate]~ draft blocks — one prompt per outline node
route("/api/draft-blocks", DraftBlocksReq, async (b) => {
  const outline = b.outline as Outline;
  const nodes = P.modelNodes(outline, b.nodeIds);
  const blocks = await mapLimit(nodes, 6, async (n) => {
    const out = await callModel({ op: `generate draft block (${n.kind})`, system: P.SYSTEM.drafter, prompt: P.draftBlockPrompt(outline, n, b.draft), schema: ParagraphOut });
    return { nodeId: n.id, text: out.paragraph.replace(/^#+\s.*\n/, "").trim() };
  });
  return { blocks };
});

if (process.env.NODE_ENV === "production") {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../dist");
  app.use(express.static(dist));
  app.get(/^\/(?!api).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
