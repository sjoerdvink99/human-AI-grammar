// HTTP API: one endpoint per transformation in design.json. The browser orchestrates the processes.
import express from "express";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { applyEdits, parsePatch, PatchError } from "../shared/patch.ts";
import { REFERENCE_STYLES, type LibraryPreset, type Rendering, type SoundSpec, type ReferenceStyle } from "../shared/types.ts";
import { describe, expand, generateReferencePatch, match, planEdits, validateSpec } from "./steps.ts";
import { encodeWav, renderPatch, SAMPLE_RATE } from "./synth.ts";
import { spectrogramPng } from "./spectrogram.ts";
import { composeSuggestions, evaluate, extractFeatures } from "./features.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LIB_DIR = path.join(root, "server", "library");

// r2* — the preset library
function loadLibrary(): LibraryPreset[] {
  return fs
    .readdirSync(LIB_DIR)
    .filter((f) => f.endsWith(".patch"))
    .sort()
    .map((f) => {
      const text = fs.readFileSync(path.join(LIB_DIR, f), "utf8");
      const p = parsePatch(text);
      return { id: f.replace(/\.patch$/, ""), name: p.name, description: p.description, text };
    });
}
const library = loadLibrary();

// Render cache: hash of patch text → samples, wav, png
const renders = new Map<string, { samples: Float32Array; wav: Buffer; png: Buffer }>();
function render(patchText: string): Rendering {
  const hash = crypto.createHash("sha1").update(patchText).digest("hex").slice(0, 16);
  let r = renders.get(hash);
  if (!r) {
    const samples = renderPatch(parsePatch(patchText));
    r = { samples, wav: encodeWav(samples), png: spectrogramPng(samples) };
    renders.set(hash, r);
  }
  return {
    hash,
    audioUrl: `/api/media/${hash}.wav`,
    visualUrl: `/api/media/${hash}.png`,
    duration: r.samples.length / SAMPLE_RATE,
  };
}

const app = express();
app.use(express.json({ limit: "2mb" }));

const wrap =
  (fn: (body: any) => Promise<unknown> | unknown) =>
  async (req: express.Request, res: express.Response) => {
    try {
      res.json(await fn(req.body ?? {}));
    } catch (e) {
      const status = e instanceof PatchError ? 400 : 500;
      console.error(e);
      res.status(status).json({ error: (e as Error).message });
    }
  };

const spec = (raw: unknown): SoundSpec => validateSpec((raw ?? {}) as Partial<SoundSpec>);

app.get("/api/library", (_req, res) => res.json(library));

// model_1 expand: r1 + r2* → r3 + r4*
app.post("/api/expand", wrap((b) => expand(String(b.request ?? ""), library)));

// human modify validation helper (r3_2): normalise a user-edited spec
app.post("/api/validate-spec", wrap((b) => spec(b.spec)));

// model_1 generate: r3_2 (+ r13*) → r4_2
app.post("/api/describe", wrap(async (b) => ({ phrases: await describe(spec(b.spec), b.phrases ?? [], b.suggestions ?? []) })));

// model_2 match: r3 + r4* + r2* → r5
app.post(
  "/api/match",
  wrap(async (b) => {
    const { preset, reason } = await match(spec(b.spec), b.phrases ?? [], library);
    return { presetId: preset.id, reason, patch: preset.text };
  }),
);

// model_1 generate: r3 + r4* + r5 (+ r13*) → r6
app.post("/api/plan-edits", wrap(async (b) => ({ edits: await planEdits(spec(b.spec), b.phrases ?? [], String(b.patch), b.suggestions ?? []) })));

// tool_1 modify: r5 + r6 → r7
app.post("/api/apply", wrap((b) => applyEdits(String(b.patch), Array.isArray(b.edits) ? b.edits : [], b.name)));

// tool_2 translate: r7 → r8 + r9
app.post("/api/render", wrap((b) => render(String(b.patch))));

// model_3 generate: r3 + r10 (+ r7) → r11
app.post(
  "/api/reference",
  wrap(async (b) => {
    const style = String(b.style) as ReferenceStyle;
    if (!REFERENCE_STYLES.includes(style)) throw new PatchError(`style must be one of ${REFERENCE_STYLES.join(", ")}`);
    const refPatch = await generateReferencePatch(spec(b.spec), style, String(b.patch ?? ""));
    return { ...render(refPatch), style };
  }),
);

// tool_3 evaluate (r8 + r11 → r12) and tool_4 compose (r12 → r13*)
app.post(
  "/api/compare",
  wrap((b) => {
    const cand = renders.get(String(b.candidateHash)) ?? (b.patch ? renders.get(render(String(b.patch)).hash) : undefined);
    const ref = renders.get(String(b.referenceHash));
    if (!cand || !ref) throw new PatchError("audio not available — render again");
    const { evaluation, comparisons } = evaluate(extractFeatures(cand.samples), extractFeatures(ref.samples));
    return { evaluation, suggestions: composeSuggestions(spec(b.spec), comparisons) };
  }),
);

app.get("/api/media/:file", (req, res) => {
  const m = /^([a-f0-9]+)\.(wav|png)$/.exec(req.params.file);
  const r = m && renders.get(m[1]);
  if (!m || !r) return res.status(404).end();
  res.type(m[2] === "wav" ? "audio/wav" : "image/png").send(m[2] === "wav" ? r.wav : r.png);
});

const port = Number(process.env.PORT ?? 5173);
if (process.env.NODE_ENV === "production") {
  app.use(express.static(path.join(root, "dist")));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(root, "dist", "index.html")));
} else {
  const { createServer } = await import("vite");
  const vite = await createServer({ configFile: path.join(root, "vite.config.ts"), server: { middlewareMode: true }, appType: "spa" });
  app.use(vite.middlewares);
}
app.listen(port, () => console.log(`Sound designer running at http://localhost:${port}`));
