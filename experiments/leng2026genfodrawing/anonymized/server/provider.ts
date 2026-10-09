// The ONE function through which every model step goes. Swap the body to change provider.
import { spawn } from "node:child_process";

export type ModelRole = "model_1" | "model_2" | "model_3" | "model_4" | "model_5";

export interface ModelCall {
  role: ModelRole;
  system: string;
  prompt: string;
  /** Absolute paths of image files the model must look at (vision input). */
  images?: string[];
  /** Directory that contains `images` (granted read access). */
  imageDir?: string;
  timeoutMs?: number;
}

/** Optional per-role model override, e.g. MODEL_3=haiku. */
function modelFor(role: ModelRole): string | undefined {
  return process.env[role.toUpperCase()] || process.env.MODEL_DEFAULT || undefined;
}

export async function callModel(call: ModelCall): Promise<string> {
  const args = ["-p", "--output-format", "json", "--system-prompt", call.system];
  const model = modelFor(call.role);
  if (model) args.push("--model", model);
  let prompt = call.prompt;
  if (call.images?.length) {
    args.push("--tools", "Read", "--allowedTools", "Read");
    if (call.imageDir) args.push("--add-dir", call.imageDir);
    prompt =
      `First use the Read tool to look at these image files:\n${call.images.map((p) => `- ${p}`).join("\n")}\n\n` +
      prompt;
  } else {
    args.push("--tools", "");
  }

  const env = { ...process.env };
  delete env.CLAUDECODE;

  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN || "claude", args, { env, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`${call.role} timed out`));
    }, call.timeoutMs ?? 240_000);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("close", (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(`${call.role}: ${parsed.result ?? "model error"}`));
        resolve(String(parsed.result ?? ""));
      } catch {
        reject(new Error(`${call.role}: CLI exited ${code}: ${(err || out).slice(0, 500)}`));
      }
    });
    child.stdin.end(prompt);
  });
}

/** Pull the first JSON value out of a model reply (tolerates code fences / prose). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[\[{]/);
  if (start < 0) throw new Error("no JSON in model output");
  const open = body[start];
  const close = open === "{" ? "}" : "]";
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < body.length; i++) {
    const c = body[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === open) depth++;
    else if (c === close && --depth === 0) return JSON.parse(body.slice(start, i + 1));
  }
  throw new Error("unterminated JSON in model output");
}
