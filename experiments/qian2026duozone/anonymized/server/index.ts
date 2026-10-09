import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { assignLayout, selectFurniture } from "./operations";

const app = express();
app.use(express.json({ limit: "2mb" }));

const Opening = z.object({
  id: z.string(),
  kind: z.enum(["door", "window"]),
  wall: z.enum(["north", "south", "east", "west"]),
  offset: z.number(),
  width: z.number(),
});
const RoomSpec = z.object({
  width: z.number().min(100).max(3000),
  depth: z.number().min(100).max(3000),
  roomType: z.string(),
  style: z.string(),
  budget: z.number().min(0),
  walkway: z.number().min(0),
  openings: z.array(Opening),
});
const Candidate = z.object({
  candidateId: z.string(),
  assetId: z.string(),
  name: z.string(),
  category: z.string(),
  width: z.number(),
  depth: z.number(),
  shape: z.enum(["rect", "round"]),
  color: z.string(),
});

app.post("/api/select", async (req, res) => {
  try {
    const body = z
      .object({ request: z.string().min(1), room: RoomSpec, candidates: z.array(Candidate).min(1) })
      .parse(req.body);
    const choices = await selectFurniture(body.request, body.room, body.candidates as never);
    res.json({ choices });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: (e as Error).message });
  }
});

app.post("/api/assign", async (req, res) => {
  try {
    const body = z.object({ prompt: z.string().min(1), candidateIds: z.array(z.string()).min(1) }).parse(req.body);
    const plan = await assignLayout(body.prompt, body.candidateIds);
    res.json({ plan });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: (e as Error).message });
  }
});

if (process.env.NODE_ENV === "production") {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist");
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`API listening on http://localhost:${port}`));
