import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import {
  DataRequestSchema,
  KnowledgeRequestSchema,
  OperationalizeRequestSchema,
  type ConceptSpec,
  type Dataset,
  type DataEvidence,
  type NodeContext,
} from "../src/shared/types";
import {
  evaluateCodeCandidates,
  expandKeywords,
  extractDataFacets,
  extractKeywords,
  generateCodeCandidates,
  generateDataSuggestions,
  generateKnowledgeSuggestions,
} from "./processes";
import { executeCandidate } from "./execute";

const app = express();
app.use(express.json({ limit: "20mb" }));

type Handler = (body: any) => Promise<unknown> | unknown;
const route = (p: string, h: Handler) =>
  app.post(p, async (req, res) => {
    const t0 = Date.now();
    try {
      const out = await h(req.body);
      console.log(`${p} ok ${Date.now() - t0}ms`);
      res.json(out);
    } catch (e) {
      console.error(`${p} failed:`, (e as Error).message);
      res.status(e instanceof z.ZodError ? 400 : 500).json({ error: (e as Error).message });
    }
  });

// Process 2
route("/api/p2/extract", (b: { context: NodeContext; evidence: DataEvidence; request: unknown }) =>
  extractDataFacets(b.context, b.evidence, DataRequestSchema.parse(b.request)),
);
route("/api/p2/generate", (b: { facets: any; request: unknown; context: NodeContext; columns: string[] }) =>
  generateDataSuggestions(b.facets, DataRequestSchema.parse(b.request), b.context, b.columns ?? []),
);

// Process 3
route("/api/p3/extract", (b: { context: NodeContext; request: unknown }) =>
  extractKeywords(b.context, KnowledgeRequestSchema.parse(b.request)),
);
route("/api/p3/expand", (b: { terms: string[]; request: unknown }) =>
  expandKeywords(z.array(z.string()).min(1).parse(b.terms), KnowledgeRequestSchema.parse(b.request)),
);
route("/api/p3/generate", (b: { terms: string[]; request: unknown; context: NodeContext }) =>
  generateKnowledgeSuggestions(z.array(z.string()).min(1).parse(b.terms), KnowledgeRequestSchema.parse(b.request), b.context),
);

// Process 4
route("/api/p4/generate", (b: { spec: ConceptSpec; request: unknown }) =>
  generateCodeCandidates(b.spec, OperationalizeRequestSchema.parse(b.request)),
);
route("/api/p4/evaluate", (b: { spec: ConceptSpec; request: unknown; candidates: any[] }) =>
  evaluateCodeCandidates(b.spec, OperationalizeRequestSchema.parse(b.request), b.candidates),
);
route("/api/p4/execute", (b: { code: string; dataset: Dataset; request: unknown }) =>
  executeCandidate(String(b.code), b.dataset, OperationalizeRequestSchema.parse(b.request).outputType),
);

if (process.env.NODE_ENV === "production") {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist");
  app.use(express.static(dist));
  app.get("/{*splat}", (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const port = Number(process.env.PORT || 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
