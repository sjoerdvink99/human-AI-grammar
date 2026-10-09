import express, { type Request, type Response } from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as steps from "./steps.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const app = express();
app.use(express.json({ limit: "2mb" }));

function route(handler: (body: any) => Promise<unknown>) {
  return async (req: Request, res: Response) => {
    try {
      res.json(await handler(req.body ?? {}));
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: (e as Error).message });
    }
  };
}

const need = (v: unknown, name: string) => {
  if (typeof v !== "string" || !v.trim()) throw new Error(`missing ${name}`);
  return v.trim();
};

// Process 1 — Create personalised sanctuary
app.post("/api/environment-question", route(async (b) => ({
  environment_question: await steps.askEnvironmentQuestion(need(b.support_need, "support_need")),
})));
app.post("/api/sound-question", route(async (b) => ({
  sound_question: await steps.askSoundQuestion(need(b.support_need, "support_need"), need(b.environment_preference, "environment_preference")),
})));
app.post("/api/companion-question", route(async (b) => ({
  companion_question: await steps.askCompanionQuestion(
    need(b.support_need, "support_need"), need(b.environment_preference, "environment_preference"), need(b.sound_preference, "sound_preference")),
})));
app.post("/api/scene-spec", route(async (b) => ({
  scene_spec: await steps.composeSceneSpec({
    support_need: need(b.support_need, "support_need"),
    environment_preference: need(b.environment_preference, "environment_preference"),
    sound_preference: need(b.sound_preference, "sound_preference"),
    companion_preference: need(b.companion_preference, "companion_preference"),
  }),
})));
app.post("/api/skybox-prompt", route(async (b) => ({ skybox_prompt: await steps.expandSkyboxPrompt(b.scene_spec) })));
app.post("/api/sound-prompt", route(async (b) => ({
  sound_prompt: await steps.expandSoundPrompt(b.scene_spec, need(b.skybox_prompt, "skybox_prompt")),
})));
app.post("/api/companion-choice", route(async (b) => ({
  companion_choice: await steps.selectCompanion(b.scene_spec, need(b.skybox_prompt, "skybox_prompt"), b.sound_prompt),
})));
app.post("/api/skybox", route(async (b) => ({ skybox_hdr: await steps.generateSkybox(need(b.skybox_prompt, "skybox_prompt")) })));
app.post("/api/soundscape", route(async (b) => ({ soundscape: await steps.generateSoundscape(b.sound_prompt) })));
app.get("/api/soundscape/:id.wav", (req, res) => {
  const wav = steps.getSoundscapeWav(req.params.id);
  if (!wav) return res.status(404).end();
  res.type("audio/wav").send(wav);
});

// Process 2 — Converse with virtual companion
app.post("/api/converse", route(async (b) => ({
  reply: await steps.converse({
    companion_id: need(b.companion_id, "companion_id"),
    scene_spec: b.scene_spec,
    history: Array.isArray(b.history) ? b.history : [],
    utterance: need(b.utterance, "utterance"),
  }),
})));

const port = Number(process.env.PORT || 5173);
if (process.env.NODE_ENV === "production") {
  app.use(express.static(path.join(root, "dist")));
} else {
  const { createServer } = await import("vite");
  const vite = await createServer({ root, server: { middlewareMode: true }, appType: "spa" });
  app.use(vite.middlewares);
}
app.listen(port, () => console.log(`System X sanctuary on http://localhost:${port}`));
