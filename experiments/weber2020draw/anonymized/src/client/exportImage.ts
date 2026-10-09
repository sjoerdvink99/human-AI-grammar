import type { Format } from "../shared/types.ts";
import { loadImage, svgDataUrl } from "./imaging.ts";

export interface ExportedFile {
  blob: Blob;
  url: string;
  filename: string;
}

/** [tool execute]: render (r4) + format (r9) -> exported file (r10). */
export async function exportImage(svg: string, width: number, height: number, format: Format, scale = 2): Promise<ExportedFile> {
  const filename = `system-x-render.${format === "jpeg" ? "jpg" : format}`;
  if (format === "svg") {
    const blob = new Blob([svg], { type: "image/svg+xml" });
    return { blob, url: URL.createObjectURL(blob), filename };
  }
  const img = await loadImage(svgDataUrl(svg));
  const c = document.createElement("canvas");
  c.width = width * scale;
  c.height = height * scale;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise<Blob>((resolve, reject) =>
    c.toBlob((b) => (b ? resolve(b) : reject(new Error("export failed"))), `image/${format}`, 0.92),
  );
  return { blob, url: URL.createObjectURL(blob), filename };
}
