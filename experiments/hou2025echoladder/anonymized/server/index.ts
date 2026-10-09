import express from "express";
import { existsSync } from "node:fs";
import path from "node:path";
import { ASSETS, ASSET_BY_ID } from "../shared/assets";
import { CATEGORIES } from "../shared/types";
import { RENDER_DIR, renderAssetPng } from "./render";
import {
  library,
  resetSession,
  runProcess1,
  runProcess2,
  runProcess5,
  runProcess6,
  runProcess7,
  runProcess8,
  session,
} from "./processes";

const app = express();
app.use(express.json({ limit: "2mb" }));

const wrap = (fn: (req: express.Request) => unknown) => (req: express.Request, res: express.Response) => {
  try {
    const out = fn(req);
    res.json(out ?? { ok: true });
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
};

app.get("/api/session", (_req, res) => res.json(session));
app.post("/api/reset", wrap(() => resetSession()));

// process 1
app.get("/api/library", (_req, res) =>
  res.json({ ...library, assets: ASSETS, categories: CATEGORIES }),
);
app.post("/api/library/relabel", wrap(() => void runProcess1(true)));
app.get("/api/assets/:id/thumb.png", (req, res) => {
  const a = ASSET_BY_ID[req.params.id];
  if (!a) return res.status(404).end();
  res.sendFile(renderAssetPng(a)); // r2 / r21
});
app.use("/api/renders", express.static(RENDER_DIR));

// process 2 (r6 arrives from the client after model_2 transcribed r5)
app.post(
  "/api/request",
  wrap((req) => {
    const text = String(req.body?.instruction ?? "").trim();
    if (!text) throw new Error("empty instruction");
    if (session.busy) throw new Error("busy");
    void runProcess2(text);
  }),
);
// process 5
app.post(
  "/api/proposals/:id/refine",
  wrap((req) => {
    if (session.busy) throw new Error("busy");
    if (!session.proposals.some((p) => p.id === String(req.params.id))) throw new Error("unknown proposal");
    void runProcess5(String(req.params.id));
  }),
);
// process 6
app.post("/api/proposals/:id/apply", wrap((req) => runProcess6(String(req.params.id))));
// process 7
app.post("/api/scene/edit", wrap((req) => runProcess7(req.body)));
// process 8
app.post("/api/scene/place", wrap((req) => runProcess8(String(req.body?.assetId))));

const dist = path.resolve("dist");
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => {
  console.log(`System X server on http://localhost:${port}`);
  // process 1 trigger: index the library at start-up when labels are missing
  if (library.labelled < library.total) void runProcess1();
});
