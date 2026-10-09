// Client calls for each transformation endpoint.
export async function uploadImage(file: File): Promise<{ imageId: string; imageUrl: string }> {
  const fd = new FormData();
  fd.append("image", file);
  const res = await fetch("/api/image", { method: "POST", body: fd });
  const body = await res.json();
  if (!res.ok) throw new Error(body.error ?? "Upload failed");
  return body;
}

export async function runOp<T>(name: string, payload: Record<string, unknown>): Promise<T[]> {
  const res = await fetch(`/api/${name}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const body = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
  return body.items as T[];
}
