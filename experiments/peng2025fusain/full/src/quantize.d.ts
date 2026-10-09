declare module 'quantize' {
  type RGB = [number, number, number];
  interface CMap {
    palette(): RGB[];
    map(color: RGB): RGB;
  }
  export default function quantize(pixels: RGB[], maxColors: number): CMap | false;
}
