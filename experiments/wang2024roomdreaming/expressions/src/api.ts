import type { Controls, DepthMap, SegmentationMap } from "../shared/types.ts";

async function post<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
  return json as T;
}

export const api = {
  uploadRoom: (dataUrl: string) => post<{ id: string }>("/api/room", { dataUrl }),
  segmentation: (id: string) => post<SegmentationMap>(`/api/room/${id}/segmentation`),
  depth: (id: string) => post<DepthMap>(`/api/room/${id}/depth`),
  directions: (body: {
    roomId?: string;
    requirements: string;
    controls: Controls;
    preferredPrompts: string[];
    segmentation: SegmentationMap;
    depth: DepthMap;
    previousDirections?: string[];
  }) => post<{ directions: string[] }>("/api/directions", body),
  generate: (body: {
    imagePrompt: string;
    segmentation: SegmentationMap;
    depth: DepthMap;
    controls: Controls;
    aspect: number;
  }) => post<{ svg: string }>("/api/generate", body),
};

/** Resize an uploaded photo to at most 1024px on the long side, as JPEG. */
export function loadAndResize(file: File): Promise<{ dataUrl: string; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 1024 / Math.max(img.width, img.height));
      const w = Math.round(img.width * scale);
      const h = Math.round(img.height * scale);
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      canvas.getContext("2d")!.drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(img.src);
      resolve({ dataUrl: canvas.toDataURL("image/jpeg", 0.9), width: w, height: h });
    };
    img.onerror = () => reject(new Error("Could not read image"));
    img.src = URL.createObjectURL(file);
  });
}

export const svgToDataUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
