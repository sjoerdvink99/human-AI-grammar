import express from "express";
import { mkdtempSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import type { EditOptions, Region, Session } from "../src/types.js";
import {
  answerQuestions,
  composeFeedback,
  decomposeRequirements,
  extractLayout,
  extractRequirements,
  generateImages,
  revisePrompts,
  runEdit,
  scoreImages,
} from "./pipeline.js";
import { mergeIntoGallery } from "./compose.js";

const app = express();
app.use(express.json({ limit: "25mb" }));

interface Internal {
  s: Session;
  dir: string;
}
const sessions = new Map<string, Internal>();

function log(s: Session, msg: string) {
  s.log.push({ t: Date.now(), msg });
  console.log(`[${s.id.slice(0, 6)}] ${msg}`);
}

function get(id: string): Internal {
  const it = sessions.get(id);
  if (!it) throw Object.assign(new Error("no such session"), { status: 404 });
  return it;
}

/** Process 1: runs automatically after the user submits r1 + r2. */
async function runProcess1(it: Internal, referencePath: string, n: number) {
  const { s, dir } = it;
  try {
    s.stage = "generating";
    log(s, `model_1 generate: drawing ${n} images`);
    s.images = await generateImages(dir, referencePath, s.prompt, n);

    s.stage = "extracting";
    log(s, "model_2 extract: requirements from prompt");
    s.requirements = await extractRequirements(dir, s.prompt);

    s.stage = "decomposing";
    log(s, `model_2 decompose: ${s.requirements.length} requirements into question graphs`);
    s.questionGraphs = await decomposeRequirements(dir, s.requirements);

    s.stage = "answering";
    log(s, "model_3 evaluate: answering questions per image");
    s.answers = await answerQuestions(dir, s.images, s.questionGraphs);

    s.stage = "scoring";
    s.scores = scoreImages(s.questionGraphs, s.answers);
    log(s, "tool_1 evaluate: scores computed");
    s.feedback = composeFeedback(s.questionGraphs, s.answers, s.scores);
    log(s, "tool_1 compose: feedback composed");

    s.stage = "revising";
    log(s, "model_2 modify: revising prompts per image");
    s.suggestedPrompts = await revisePrompts(dir, s.images.map((i) => i.id), s.requirements, s.scores, s.feedback);

    s.stage = "ready";
    log(s, "ready — select images to edit");
  } catch (e) {
    s.stage = "error";
    s.error = (e as Error).message;
    log(s, `error: ${s.error}`);
  }
}

// ---- Process 1 start: (r1_1) + (r2_1)
app.post("/api/sessions", (req, res) => {
  const { referenceImage, prompt, count } = req.body as { referenceImage?: string; prompt?: string; count?: number };
  const m = referenceImage?.match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/);
  if (!m) return res.status(400).json({ error: "reference image (PNG/JPEG/WebP) is required" });
  if (!prompt?.trim()) return res.status(400).json({ error: "prompt is required" });
  const n = Math.max(1, Math.min(6, Number(count) || 4));
  const dir = mkdtempSync(join(tmpdir(), "systemx-"));
  const ext = m[1] === "jpg" ? "jpeg" : m[1];
  const referencePath = join(dir, `reference.${ext}`);
  writeFileSync(referencePath, Buffer.from(m[2], "base64"));
  const s: Session = {
    id: randomUUID(),
    stage: "idle",
    log: [],
    referenceImage: referenceImage!,
    prompt: prompt.trim(),
    images: [],
    requirements: [],
    questionGraphs: [],
    answers: {},
    scores: {},
    feedback: {},
    suggestedPrompts: {},
  };
  const it = { s, dir };
  sessions.set(s.id, it);
  void runProcess1(it, referencePath, n);
  res.json(s);
});

app.get("/api/sessions/:id", (req, res) => res.json(get(req.params.id).s));

// ---- Process 2: P2.3–P2.6 after human select (r10) + specify (r11, r12, r13)
app.post("/api/sessions/:id/edit", async (req, res) => {
  const it = get(req.params.id);
  const { s, dir } = it;
  if (s.stage !== "ready" && s.stage !== "reviewed") return res.status(409).json({ error: `cannot edit in stage ${s.stage}` });
  const { selectedIds, regions, instruction, options } = req.body as {
    selectedIds: string[];
    regions: Record<string, Region[]>;
    instruction: string;
    options: EditOptions;
  };
  if (!selectedIds?.length) return res.status(400).json({ error: "select at least one image" });
  if (!instruction?.trim()) return res.status(400).json({ error: "edit instruction is required" });
  s.stage = "editing";
  s.verdict = undefined;
  log(s, `tool_2 compose: ${selectedIds.length} image(s) into composite; model_4 modify; tool_2 decompose`);
  res.json(s);
  try {
    const before: Record<string, string> = {};
    for (const id of selectedIds) before[id] = s.images.find((i) => i.id === id)!.svg;
    const r = await runEdit(dir, s.images, selectedIds, regions ?? {}, instruction.trim(), options);
    s.images = mergeIntoGallery(s.images, r.panels); // P2.6 -> r3_2
    s.pendingEdit = { imageIds: selectedIds, before, after: r.panels, compositePng: r.compositePng, instruction };
    s.stage = "review";
    log(s, "tool_2 compose: edited panels merged into gallery — review the result");
  } catch (e) {
    s.stage = "ready";
    s.error = (e as Error).message;
    log(s, `edit failed: ${s.error}`);
  }
});

// ---- P2.7 human evaluate: (r3_2)* -> (r18_1: verdict)
app.post("/api/sessions/:id/verdict", (req, res) => {
  const { s } = get(req.params.id);
  const verdict = req.body?.verdict;
  if (s.stage !== "review" || !s.pendingEdit) return res.status(409).json({ error: "nothing to review" });
  if (verdict !== "accept" && verdict !== "reject") return res.status(400).json({ error: "verdict must be accept or reject" });
  s.verdict = verdict;
  if (verdict === "reject") {
    // Revert to r3_1 for the edited items (drop the version just pushed).
    s.images = s.images.map((img) =>
      s.pendingEdit!.before[img.id] !== undefined
        ? { ...img, svg: s.pendingEdit!.before[img.id], versions: img.versions.slice(0, -1) }
        : img,
    );
  }
  s.stage = "reviewed";
  log(s, `human evaluate: ${verdict}`);
  res.json(s);
});

// ---- P2.8 human modify: loop back to the gallery state (r3, r7, r9)
app.post("/api/sessions/:id/edit-again", (req, res) => {
  const { s } = get(req.params.id);
  if (s.stage !== "reviewed") return res.status(409).json({ error: "review the edit first" });
  s.pendingEdit = undefined;
  s.verdict = undefined;
  s.error = undefined;
  s.stage = "ready";
  log(s, "human modify: back to gallery for another round");
  res.json(s);
});

// ---- Process 3: (r3_2)* -> [model_5 translate] -> (r19_1: layout)
app.post("/api/sessions/:id/layout", async (req, res) => {
  const it = get(req.params.id);
  const { s, dir } = it;
  if (!s.images.length) return res.status(409).json({ error: "no images yet" });
  if (s.layoutBusy) return res.status(409).json({ error: "already running" });
  s.layoutBusy = true;
  s.layoutError = undefined;
  log(s, "model_5 translate: extracting spatial layout");
  res.json(s);
  try {
    s.layout = await extractLayout(dir, s.images);
    log(s, "layout ready");
  } catch (e) {
    s.layoutError = (e as Error).message;
    log(s, `layout failed: ${s.layoutError}`);
  } finally {
    s.layoutBusy = false;
  }
});

app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  res.status(err.status ?? 500).json({ error: err.message });
});

// Production: serve the built frontend.
const dist = join(dirname(fileURLToPath(import.meta.url)), "..", "dist");
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(join(dist, "index.html")));
}

const port = Number(process.env.PORT || 3001);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
