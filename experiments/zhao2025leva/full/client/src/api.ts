// Thin client for the backend. Every model step is a server endpoint.
async function req<T>(method: "GET" | "POST", url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({ error: res.statusText }));
  if (!res.ok) throw new Error(json.error ?? res.statusText);
  return json as T;
}
export const get = <T,>(url: string) => req<T>("GET", url);
export const post = <T,>(url: string, body: unknown = {}) => req<T>("POST", url, body);
