import express, { type Request, type Response } from "express";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import * as AI from "./ai.js";
import {
  CellRef,
  ProjectContext,
  Questionnaire,
  QUALITY_DIMENSIONS,
  TopicAssignment,
  newId,
  type Project,
} from "../shared/schemas.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA_DIR = path.join(root, "data", "projects");
const PORT = Number(process.env.PORT ?? 8787);

// ---------------- persistence: one JSON file per project ----------------
const fileOf = (id: string) => {
  if (!/^p_[a-z0-9]+$/.test(id)) throw new AI.StepError("Bad project id");
  return path.join(DATA_DIR, `${id}.json`);
};
async function loadProject(id: string): Promise<Project> {
  return JSON.parse(await fs.readFile(fileOf(id), "utf8"));
}
async function saveProject(p: Project): Promise<Project> {
  p.updatedAt = new Date().toISOString();
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(fileOf(p.id), JSON.stringify(p, null, 2));
  return p;
}

const app = express();
app.use(express.json({ limit: "2mb" }));

/** wrap a handler: validate body with zod, map errors to JSON */
function route<S extends z.ZodType>(schema: S, fn: (body: z.infer<S>, req: Request) => Promise<unknown>) {
  return async (req: Request, res: Response) => {
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: z.prettifyError(parsed.error) });
    try {
      res.json(await fn(parsed.data, req));
    } catch (e) {
      const err = e as Error & { status?: number; code?: string };
      const status = err.code === "ENOENT" ? 404 : err.status ?? 502;
      console.error(`[api] ${req.path}:`, err.message);
      res.status(status).json({ error: err.message });
    }
  };
}

// ---------------- projects ----------------
app.get(
  "/api/projects",
  route(z.any(), async () => {
    await fs.mkdir(DATA_DIR, { recursive: true });
    const files = (await fs.readdir(DATA_DIR)).filter((f) => f.endsWith(".json"));
    const projects = await Promise.all(files.map((f) => loadProject(f.replace(/\.json$/, ""))));
    return projects
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((p) => ({ id: p.id, title: p.project_context.title, guideType: p.project_context.guideType, updatedAt: p.updatedAt }));
  })
);

app.get("/api/projects/:id", route(z.any(), async (_b, req) => loadProject(req.params.id)));

// Project creation: process 2 (draft questionnaire) and process 8 step 1 (topics) run together.
app.post(
  "/api/projects",
  route(z.object({ project_context: ProjectContext }), async ({ project_context }) => {
    const [questionnaire, topics] = await Promise.all([
      AI.generateQuestionnaire(project_context),
      AI.identifyTopics(project_context).catch((e) => {
        console.warn("topic identification failed; user can retry", e.message);
        return [] as string[];
      }),
    ]);
    const now = new Date().toISOString();
    return saveProject({
      id: newId("p"),
      createdAt: now,
      updatedAt: now,
      project_context,
      questionnaireHistory: [questionnaire],
      topics,
      topicsEditedByUser: false,
      topic_assignments: null,
      assignmentsSignature: null,
    });
  })
);

const ProjectBody = z.object({
  project_context: ProjectContext,
  questionnaireHistory: z.array(Questionnaire).min(1),
  topics: z.array(z.string()),
  topicsEditedByUser: z.boolean(),
  topic_assignments: z.array(TopicAssignment).nullable(),
  assignmentsSignature: z.string().nullable(),
});
app.put(
  "/api/projects/:id",
  route(ProjectBody, async (body, req) => {
    const existing = await loadProject(req.params.id);
    return saveProject({ ...existing, ...body, questionnaireHistory: body.questionnaireHistory.slice(-50) });
  })
);

app.delete(
  "/api/projects/:id",
  route(z.any(), async (_b, req) => {
    await fs.unlink(fileOf(req.params.id));
    return { ok: true };
  })
);

// ---------------- model steps (stateless: the client sends the representations of the current state) ----------------
app.post(
  "/api/ai/context-suggestions",
  route(z.object({ project_context: ProjectContext, field: z.string(), label: z.string() }), async (b) => ({
    context_suggestions: await AI.suggestContextDetail(b.project_context, b.field, b.label),
  }))
);

app.post(
  "/api/ai/questionnaire",
  route(z.object({ project_context: ProjectContext }), async (b) => ({
    questionnaire: await AI.generateQuestionnaire(b.project_context),
  }))
);

app.post(
  "/api/ai/rewordings",
  route(z.object({ project_context: ProjectContext, questionnaire: Questionnaire, reword_target: CellRef }), async (b) => ({
    rewordings: await AI.rewordQuestion(b.project_context, b.questionnaire, b.reword_target),
  }))
);

app.post(
  "/api/ai/custom-rewordings",
  route(
    z.object({
      project_context: ProjectContext,
      questionnaire: Questionnaire,
      custom_reword_target: CellRef,
      reword_request: z.string().max(1000),
    }),
    async (b) => ({
      custom_rewordings: await AI.customRewordQuestion(
        b.project_context,
        b.questionnaire,
        b.custom_reword_target,
        b.reword_request
      ),
    })
  )
);

app.post(
  "/api/ai/quality-checks",
  route(z.object({ questionnaire: Questionnaire, check_target: CellRef }), async (b) =>
    AI.checkQuality(b.questionnaire, b.check_target)
  )
);

const RationaleBody = z.object({ dimension: z.enum(QUALITY_DIMENSIONS), text: z.string() });
app.post(
  "/api/ai/check-rewordings",
  route(
    z.object({ questionnaire: Questionnaire, check_target: CellRef, rationales: z.array(RationaleBody) }),
    async (b) => ({ check_rewordings: await AI.improveQuestion(b.questionnaire, b.check_target, b.rationales) })
  )
);

app.post(
  "/api/ai/topics",
  route(z.object({ project_context: ProjectContext }), async (b) => ({ topics: await AI.identifyTopics(b.project_context) }))
);

app.post(
  "/api/ai/topic-assignments",
  route(z.object({ questionnaire: Questionnaire, topics: z.array(z.string()) }), async (b) => ({
    topic_assignments: await AI.assignTopics(b.questionnaire, b.topics),
  }))
);

const TopicStepBody = z.object({
  project_context: ProjectContext,
  questionnaire: Questionnaire,
  topic_assignments: z.array(TopicAssignment),
  topic: z.string().min(1),
});
app.post(
  "/api/ai/addition-suggestions",
  route(TopicStepBody, async (b) => ({
    addition_suggestions: await AI.suggestAdditions(b.project_context, b.questionnaire, b.topic_assignments, b.topic),
  }))
);
app.post(
  "/api/ai/deletion-suggestions",
  route(TopicStepBody, async (b) => ({
    deletion_suggestions: await AI.suggestDeletions(b.project_context, b.questionnaire, b.topic_assignments, b.topic),
  }))
);

// ---------------- static client in production ----------------
if (process.env.NODE_ENV === "production") {
  const dist = path.join(root, "dist");
  app.use(express.static(dist));
  app.get("*", (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

app.listen(PORT, () => console.log(`System X server on http://localhost:${PORT}`));
