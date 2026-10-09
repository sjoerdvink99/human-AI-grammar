import express from "express";
import http from "node:http";
import path from "node:path";
import fs from "node:fs";
import { WebSocketServer } from "ws";
import { NUMERIC_META_FIELDS, type SessionFilters } from "../../shared/types.ts";
import { LiveRuntime } from "./live.ts";
import { MODEL, PROVIDER } from "./model/provider.ts";
import { filterSessions, framePath, listSessions, loadSession } from "./store.ts";

const PORT = Number(process.env.PORT ?? 5174);
const app = express();
app.use(express.json());
const live = new LiveRuntime();

app.get("/api/info", (_req, res) => res.json({ provider: PROVIDER, model: MODEL }));

// ---- live (process 1/2)
app.get("/api/live/frame/:id", (req, res) => {
  const png = live.frame(req.params.id);
  if (!png) return res.status(404).end();
  res.type("png").set("Cache-Control", "max-age=3600").send(png);
});
app.post("/api/record/start", (_req, res) => res.json(live.startRecording()));
app.post("/api/record/stop", (req, res) => res.json({ meta: live.stopRecording(req.body?.name) }));

// ---- offline (process 3-6)
/** sessions_1 + session_filters_1 -> [tool select] -> matching_sessions_1 */
app.get("/api/sessions", (req, res) => {
  const filters: SessionFilters = {};
  for (const f of NUMERIC_META_FIELDS) {
    const v = req.query[f];
    if (typeof v === "string") {
      const [lo, hi] = v.split(",").map(Number);
      if (Number.isFinite(lo) && Number.isFinite(hi)) filters[f] = [lo, hi];
    }
  }
  const all = listSessions();
  res.json({ all, matching: filterSessions(all, filters) });
});
app.get("/api/sessions/:id", (req, res) => {
  const s = loadSession(req.params.id);
  if (!s) return res.status(404).json({ error: "not found" });
  res.json(s);
});
app.get("/api/sessions/:id/frames/:t", (req, res) => {
  const p = framePath(req.params.id, req.params.t);
  if (!p) return res.status(404).end();
  res.set("Cache-Control", "max-age=86400").sendFile(p);
});

const dist = path.resolve("web/dist");
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api|ws).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: "/ws/live" });
wss.on("connection", (ws) => live.addClient(ws));
server.listen(PORT, () => console.log(`System X server on http://localhost:${PORT} (model provider ${PROVIDER}:${MODEL})`));
