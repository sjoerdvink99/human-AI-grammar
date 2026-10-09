import type { GenerationSettings, SampledParameters } from "../types";

/**
 * [tool select] prompt + generation_settings -> sampled_parameters*
 * Samples one hyper-parameter set per requested image: guidance scale spread
 * evenly (with jitter) across the user's range, and a random seed.
 */
export function sampleParameters(
  settings: GenerationSettings,
  rng: () => number = Math.random,
  idPrefix = "p",
): SampledParameters[] {
  const count = Math.max(1, Math.min(12, Math.round(settings.count)));
  const lo = Math.min(settings.guidanceMin, settings.guidanceMax);
  const hi = Math.max(settings.guidanceMin, settings.guidanceMax);
  const out: SampledParameters[] = [];
  for (let i = 0; i < count; i++) {
    // stratified sampling so the range is covered
    const t = count === 1 ? rng() : (i + rng()) / count;
    const guidanceScale = Math.round((lo + t * (hi - lo)) * 10) / 10;
    out.push({
      id: `${idPrefix}${i}`,
      guidanceScale,
      seed: Math.floor(rng() * 2 ** 31),
      steps: 50,
      width: 512,
      height: 512,
    });
  }
  return out;
}
