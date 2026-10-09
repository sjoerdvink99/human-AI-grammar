import type {
  AttributeLabel,
  Collection,
  Concept,
  Dataset,
  Query,
  Ranking,
  SearchResult,
  TopicLabel,
} from "../shared/types.ts";
import type { Geography } from "./lib/spatial.ts";

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error ?? res.statusText);
  return json as T;
}

export async function startInterpretation(question: string, text: string, image: File | null) {
  const fd = new FormData();
  fd.append("question", question);
  fd.append("text", text);
  if (image) fd.append("image", image);
  const res = await fetch("/api/interpret/start", { method: "POST", body: fd });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error ?? res.statusText);
  return json.session as string;
}
export const extract = (session: string) => post<{ concepts: Concept[] }>("/api/interpret/extract", { session });
export const assignAttributes = (session: string, concepts: Concept[]) =>
  post<{ attributes: AttributeLabel[] }>("/api/interpret/attributes", { session, concepts });
export const assignTopic = (session: string, concepts: Concept[], attributes: AttributeLabel[]) =>
  post<{ topic: TopicLabel }>("/api/interpret/topic", { session, concepts, attributes });

export const buildQuery = (
  session: string,
  collection: Collection,
  concepts: Concept[],
  attributes: AttributeLabel[],
  topic: TopicLabel | null,
) => post<{ query: Query }>("/api/query", { session, collection, concepts, attributes, topic });
export const search = (query: Query, ranking: Ranking) => post<{ results: SearchResult[] }>("/api/search", { query, ranking });

export async function getDataset(id: string): Promise<Dataset> {
  const res = await fetch(`/api/datasets/${id}`);
  if (!res.ok) throw new Error("Could not load dataset");
  return res.json();
}
export async function getGeography(): Promise<Geography> {
  return (await fetch("/api/geography")).json();
}
