"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { nearest } from "@/domain/systems/embedding";
import type { EmbedRequest, EmbedResponse } from "./embed.worker";

export interface Match {
  key: string;
  score: number;
}

export type SearchState =
  | { status: "idle" }
  | { status: "loading"; query: string }
  | { status: "done"; query: string; matches: Match[] }
  | { status: "error"; query: string; message: string };

const vectorsUrl = `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/embeddings/vectors.bin`;

async function fetchVectors(): Promise<Int8Array> {
  const response = await fetch(vectorsUrl);
  if (!response.ok) throw new Error(`Could not load ${vectorsUrl} (${response.status})`);
  return new Int8Array(await response.arrayBuffer());
}

export function useSimilarSearch(keys: string[], limit = 12) {
  const worker = useRef<Worker | undefined>(undefined);
  const vectors = useRef<Promise<Int8Array> | undefined>(undefined);
  const latest = useRef(0);
  const [state, setState] = useState<SearchState>({ status: "idle" });

  useEffect(() => () => worker.current?.terminate(), []);

  const embed = useCallback((id: number, text: string) => {
    worker.current ??= new Worker(new URL("./embed.worker.ts", import.meta.url), { type: "module" });
    const target = worker.current;
    return new Promise<Float32Array>((resolve, reject) => {
      const listen = ({ data }: MessageEvent<EmbedResponse>) => {
        if (data.id !== id) return;
        target.removeEventListener("message", listen);
        if ("error" in data) reject(new Error(data.error));
        else resolve(data.vector);
      };
      target.addEventListener("message", listen);
      target.postMessage({ id, text } satisfies EmbedRequest);
    });
  }, []);

  const search = useCallback(
    async (text: string) => {
      const query = text.trim();
      const id = ++latest.current;
      if (!query) return setState({ status: "idle" });
      setState({ status: "loading", query });
      try {
        vectors.current ??= fetchVectors();
        const [vector, data] = await Promise.all([embed(id, query), vectors.current]);
        const matches = nearest(vector, data, limit).map(({ index, score }) => ({ key: keys[index], score }));
        if (id === latest.current) setState({ status: "done", query, matches });
      } catch (error) {
        vectors.current = undefined;
        if (id === latest.current) setState({ status: "error", query, message: error instanceof Error ? error.message : String(error) });
      }
    },
    [embed, keys, limit],
  );

  const clear = useCallback(() => {
    latest.current += 1;
    setState({ status: "idle" });
  }, []);

  return { state, search, clear };
}
