// The single entry point for every model step. Swap providers with MODEL_PROVIDER=claude|local.
import { TASKS } from './tasks.js';
import { callClaude } from './claudeCli.js';

const PROVIDERS = {
  claude: async (task, input) => TASKS[task].validate(await callClaude(TASKS[task].prompt(input)), input),
  local: async (task, input) => TASKS[task].local(input),
};

export const PROVIDER = process.env.MODEL_PROVIDER || 'claude';

/**
 * runModel(task, input) -> { output, provider, fallbackReason? }
 * The configured provider is tried first; if it fails or its output does not validate,
 * the deterministic local algorithm is used and the fallback is reported to the UI.
 */
export async function runModel(task, input) {
  if (!TASKS[task]) throw new Error(`unknown model task ${task}`);
  const t0 = Date.now();
  try {
    const output = await PROVIDERS[PROVIDER](task, input);
    console.log(`[model] ${task} via ${PROVIDER} in ${Date.now() - t0} ms`);
    return { output, provider: PROVIDER };
  } catch (e) {
    if (PROVIDER === 'local') throw e;
    console.warn(`[model] ${task} via ${PROVIDER} failed (${e.message}); using local fallback`);
    return { output: TASKS[task].local(input), provider: 'local', fallbackReason: e.message };
  }
}
