// HTTP API: one endpoint per transformation in design.json.
import express from "express";
import { existsSync } from "node:fs";
import { join } from "node:path";
import * as ops from "./ops.js";
import { tool1Extract, profileExtraTerms } from "./tool.js";

const app = express();
app.use(express.json({ limit: "25mb" }));

type Handler = (body: any) => Promise<unknown> | unknown;
const route = (path: string, fn: Handler) =>
  app.post(path, async (req, res) => {
    const t0 = Date.now();
    try {
      const result = await fn(req.body ?? {});
      console.log(`${path} ok ${Date.now() - t0}ms`);
      res.json({ result });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      console.error(`${path} failed: ${message}`);
      res.status(500).json({ error: message });
    }
  });

// tool_1 extract (processes 1, 5, 7)
route("/api/tool1/extract", (b) => tool1Extract(String(b.text ?? ""), b.profile ? profileExtraTerms(b.profile) : []));

route("/api/model1/assign", (b) => ops.model1Assign(b));
route("/api/model1/select-pair", (b) => ops.model1SelectPair(b));
route("/api/model1/select-one", (b) => ops.model1SelectOne(b));
route("/api/model2/generate", (b) => ops.model2GenerateIdeas(b));
route("/api/model2/generate-edit-ideas", (b) => ops.model2GenerateEditIdeas(b));
route("/api/model2/expand", (b) => ops.model2Expand(b));
route("/api/model3/expand-scene", (b) => ops.model3ExpandScene(b));
route("/api/model3/expand-edit", (b) => ops.model3ExpandEdit(b));
route("/api/model3/generate-copy", (b) => ops.model3GenerateCopy(b));
route("/api/model3/expand-concept", (b) => ops.model3ExpandConcept(b));
route("/api/model4/translate-prompts", (b) => ops.model4TranslatePrompts(b));
route("/api/model4/select-edit-type", (b) => ops.model4SelectEditType(b));
route("/api/model4/translate-edit", (b) => ops.model4TranslateEdit(b));
route("/api/model5/extract", (b) => ops.model5ExtractProfile(b));
route("/api/model6/generate", (b) => ops.model6GenerateImage(b));
route("/api/model7/modify", (b) => ops.model7Modify(b));
route("/api/model8/describe", (b) => ops.model8Describe(b));

const dist = join(process.cwd(), "dist");
if (process.env.NODE_ENV === "production" && existsSync(dist)) {
  app.use(express.static(dist));
  app.get("/{*splat}", (_req, res) => res.sendFile(join(dist, "index.html")));
}

const port = Number(process.env.PORT) || 8787;
const server = app.listen(port, () => console.log(`System X API on http://localhost:${port}`));
server.requestTimeout = 0; // SVG generation/editing can take several minutes
server.headersTimeout = 0;
