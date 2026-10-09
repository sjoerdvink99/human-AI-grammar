/** Client for the model endpoint. Returns the validated SVG produced by the model. */
export async function requestGeneration(body: Record<string, unknown>): Promise<string> {
  const r = await fetch('/api/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || typeof j.svg !== 'string') throw new Error(j.error || `Generation failed (${r.status})`);
  return j.svg;
}
