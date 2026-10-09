import express, { type Request, type Response } from "express";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import {
  ArtDirectionSchema,
  EDIT_MODES,
  FocusSchema,
  IllustrationSchema,
  StoryGraphSchema,
  type Project,
} from "../shared/types.js";
import { SEED_PROJECT } from "./seed.js";
import { composeRenderRequest, selectScene } from "./tools.js";
import {
  expandPrompt,
  generateSceneCaption,
  generateText,
  matchPassages,
  realignPrompt,
  refinePrompt,
  renderVariants,
} from "./processes.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DATA_FILE = join(root, "data", "project.json");

function loadProject(): Project {
  if (!existsSync(DATA_FILE)) return structuredClone(SEED_PROJECT);
  return JSON.parse(readFileSync(DATA_FILE, "utf8")) as Project;
}
function saveProject(p: Project) {
  mkdirSync(dirname(DATA_FILE), { recursive: true });
  writeFileSync(DATA_FILE, JSON.stringify(p, null, 2));
}

const app = express();
app.use(express.json({ limit: "20mb" }));

/** Wrap a handler: validate body with a schema, run, return JSON or a 4xx/5xx error. */
function route<S extends z.ZodTypeAny>(schema: S, fn: (body: z.infer<S>) => Promise<unknown> | unknown) {
  return async (req: Request, res: Response) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.message });
    try {
      res.json(await fn(parsed.data));
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: (e as Error).message });
    }
  };
}

const ProjectSchema = z.object({
  story: z.string(),
  storyGraph: StoryGraphSchema,
  illustrations: z.array(IllustrationSchema),
  artDirection: ArtDirectionSchema,
  rounds: z.array(z.any()),
});

app.get("/api/project", (_req, res) => res.json(loadProject()));
app.put("/api/project", route(ProjectSchema, (p) => (saveProject(p as Project), { ok: true })));
app.post("/api/project/reset", (_req, res) => {
  saveProject(structuredClone(SEED_PROJECT));
  res.json(loadProject());
});

// ---- Process 1 ----
app.post(
  "/api/p1/select",
  route(
    z.object({ story: z.string(), storyGraph: StoryGraphSchema, illustrations: z.array(IllustrationSchema), sceneId: z.string() }),
    (b) => selectScene({ ...b, artDirection: SEED_PROJECT.artDirection, rounds: [] }, b.sceneId),
  ),
);
app.post(
  "/api/p1/caption",
  route(z.object({ scenePassage: z.string().min(1), sceneSvg: z.string().nullable() }), async (b) => ({
    caption: await generateSceneCaption(b.scenePassage, b.sceneSvg),
  })),
);

// ---- Process 2 ----
app.post(
  "/api/p2/generate",
  route(z.object({ story: z.string(), writingRequest: z.string().min(1) }), async (b) => ({
    text: await generateText(b.story, b.writingRequest),
  })),
);

// ---- Process 3 ----
const P3Base = z.object({ story: z.string(), artDirection: ArtDirectionSchema, baseSvg: z.string(), focus: FocusSchema });
app.post(
  "/api/p3/match",
  route(P3Base.extend({ editRequest: z.string().min(1) }), async (b) => ({ matchedPassages: await matchPassages(b) })),
);
app.post(
  "/api/p3/expand",
  route(P3Base.extend({ editRequest: z.string().min(1), matchedPassages: z.array(z.string()) }), async (b) => ({
    expandedPrompt: await expandPrompt(b),
  })),
);
app.post(
  "/api/p3/refine",
  route(P3Base.extend({ expandedPrompt: z.string().min(1) }), async (b) => ({ refinedPrompt: await refinePrompt(b) })),
);
const ComposeBody = z.object({
  refinedPrompt: z.string().min(1),
  focus: FocusSchema,
  artDirection: ArtDirectionSchema,
  baseSvg: z.string(),
  editMode: z.enum(EDIT_MODES),
  variantCount: z.number().int().min(1).max(4).optional(),
});
app.post("/api/p3/compose", route(ComposeBody, (b) => composeRenderRequest(b)));
app.post(
  "/api/p3/render",
  route(
    z.object({
      baseSvg: z.string(),
      prompt: z.string().min(1),
      style: z.string(),
      palette: z.array(z.string()),
      mode: z.enum(EDIT_MODES),
      variantCount: z.number().int().min(1).max(4),
    }),
    async (b) => ({ variants: await renderVariants(b) }),
  ),
);

// ---- Process 4 ----
app.post(
  "/api/p4/realign",
  route(z.object({ editedPrompt: z.string().min(1), focus: FocusSchema, artDirection: ArtDirectionSchema }), async (b) => ({
    refinedPrompt: await realignPrompt(b),
  })),
);

if (process.env.NODE_ENV === "production") {
  app.use(express.static(join(root, "dist")));
  app.get(/^\/(?!api).*/, (_req, res) => res.sendFile(join(root, "dist", "index.html")));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`Server on http://localhost:${port}`));
