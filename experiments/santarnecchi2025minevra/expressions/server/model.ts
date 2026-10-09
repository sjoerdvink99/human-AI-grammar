// Every model step in the design goes through callModel(). Swap its body to change provider.
import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { extractJson, sanitizeSvg, validatePrimitiveModel } from "../shared/validate.ts";
import type { GeneratedImage, PrimitiveModel } from "../shared/types.ts";

export interface ModelCall {
  prompt: string;
  system?: string;
  /** Local files the model may read (e.g. an image). Gives the model the Read tool only. */
  files?: string[];
  timeoutMs?: number;
}

/** Provider: the local Claude Code CLI, `claude -p --output-format json`, run with CLAUDECODE removed. */
export async function callModel({ prompt, system, files = [], timeoutMs = 180_000 }: ModelCall): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ["-p", prompt, "--output-format", "json"];
  if (system) args.push("--system-prompt", system);
  if (process.env.CLAUDE_MODEL) args.push("--model", process.env.CLAUDE_MODEL);
  if (files.length) {
    const dirs = [...new Set(files.map((f) => path.dirname(f)))];
    args.push("--tools", "Read", "--allowedTools", "Read", "--add-dir", ...dirs);
  } else {
    args.push("--tools", "");
  }
  const cwd = files.length ? path.dirname(files[0]) : tmpdir();

  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn("claude", args, { env, cwd, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error("model call timed out"));
    }, timeoutMs);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited with ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
  });

  let parsed: { result?: string; is_error?: boolean };
  try {
    parsed = JSON.parse(stdout);
  } catch {
    throw new Error("could not parse CLI output: " + stdout.slice(0, 300));
  }
  if (parsed.is_error || typeof parsed.result !== "string") {
    throw new Error("model error: " + String(parsed.result ?? "no result").slice(0, 300));
  }
  return parsed.result;
}

// ---------- model_1 generate~ : augmented_prompt -> images (*) ----------

const IMAGE_SYSTEM =
  "You are an illustrator that draws with SVG. You output one JSON object and nothing else.";

const VARIATIONS = [
  "a classic, typical design",
  "a stylised, slightly playful design",
  "a detailed, realistic-looking design",
  "a minimal, chunky low-poly look",
];

export async function generateImages(augmentedPrompt: string, count = 4): Promise<GeneratedImage[]> {
  const jobs = Array.from({ length: count }, (_, i) =>
    callModel({
      system: IMAGE_SYSTEM,
      prompt:
        `Draw this as an SVG illustration: ${augmentedPrompt}\n` +
        `Variation: ${VARIATIONS[i % VARIATIONS.length]}.\n` +
        `Rules: viewBox="0 0 512 512"; the first element is <rect width="512" height="512" fill="#ffffff"/>; ` +
        `the object fills about 70% of the canvas and does not touch the edges; use solid fills with darker outlines ` +
        `and simple shading; no text, no gradients that reach the edges, no external images, no scripts.\n` +
        `Reply with JSON only: {"caption": "<5-10 word description>", "svg": "<svg ...>...</svg>"}`,
    }).then((text) => {
      const obj = extractJson(text) as { caption?: unknown; svg?: unknown };
      return {
        id: randomUUID(),
        caption: typeof obj.caption === "string" ? obj.caption.slice(0, 120) : "",
        svg: sanitizeSvg(obj.svg),
      } satisfies GeneratedImage;
    }),
  );
  const settled = await Promise.allSettled(jobs);
  const images = settled.flatMap((s) => (s.status === "fulfilled" ? [s.value] : []));
  if (images.length === 0) {
    const first = settled.find((s) => s.status === "rejected") as PromiseRejectedResult | undefined;
    throw new Error("no valid images were generated: " + String(first?.reason?.message ?? ""));
  }
  return images;
}

// ---------- model_2 generate~ : image_2 -> generated_model ----------

const MODEL3D_SYSTEM =
  "You reconstruct 3D objects from a single image as a set of coloured geometric primitives. You output one JSON object and nothing else.";

export async function imageTo3D(pngBase64: string, hint: string): Promise<PrimitiveModel> {
  const dir = await mkdtemp(path.join(tmpdir(), "systemx-"));
  const file = path.join(dir, "image.png");
  try {
    await writeFile(file, Buffer.from(pngBase64, "base64"));
    const text = await callModel({
      system: MODEL3D_SYSTEM,
      files: [file],
      prompt:
        `Read the image at ${file}. It shows one object on a transparent background` +
        (hint ? ` (described as: "${hint.replace(/"/g, "'")}")` : "") +
        `. Rebuild it in 3D from primitives so that it looks like the image from every side.\n` +
        `Coordinates: metres, y is up, the object stands on y=0, centred on x=0,z=0, front faces +z. ` +
        `Primitives are unit-sized before scaling: box 1x1x1, sphere diameter 1, cylinder and cone diameter 1 and height 1 along y, ` +
        `torus outer diameter 1 lying in the x-y plane. rotation is Euler XYZ in radians. Use 6-60 parts and the colours from the image.\n` +
        `Reply with JSON only: {"name": "<short object name>", "parts": [{"shape": "box|sphere|cylinder|cone|torus", ` +
        `"position": [x,y,z], "rotation": [x,y,z], "scale": [x,y,z], "color": "#rrggbb"}]}`,
    });
    return validatePrimitiveModel(extractJson(text));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
