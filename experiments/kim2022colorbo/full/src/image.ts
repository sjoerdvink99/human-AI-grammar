// Plain RGBA image type so image-processing tools are testable outside the browser.
export interface RGBAImage { width: number; height: number; data: Uint8ClampedArray; }

export function createImage(width: number, height: number, fill?: [number, number, number, number]): RGBAImage {
  const data = new Uint8ClampedArray(width * height * 4);
  if (fill) for (let i = 0; i < data.length; i += 4) data.set(fill, i);
  return { width, height, data };
}

export function cloneImage(img: RGBAImage): RGBAImage {
  return { width: img.width, height: img.height, data: new Uint8ClampedArray(img.data) };
}

export function fromImageData(d: ImageData): RGBAImage {
  return { width: d.width, height: d.height, data: new Uint8ClampedArray(d.data) };
}

export function toCanvas(img: RGBAImage, canvas = document.createElement('canvas')): HTMLCanvasElement {
  canvas.width = img.width;
  canvas.height = img.height;
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
  return canvas;
}
