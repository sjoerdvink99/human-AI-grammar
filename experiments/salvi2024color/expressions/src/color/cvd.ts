// Colour-vision-deficiency simulation (Machado, Oliveira & Fernandes 2009, severity 1.0),
// applied in linear RGB.
import { RGB, clamp01, linearToSrgb, srgbToLinear } from './convert';

export type CvdType = 'protan' | 'deutan' | 'tritan';
export const CVD_TYPES: CvdType[] = ['protan', 'deutan', 'tritan'];
export const CVD_LABELS: Record<CvdType, string> = {
  protan: 'Protanopia',
  deutan: 'Deuteranopia',
  tritan: 'Tritanopia',
};

const M: Record<CvdType, number[][]> = {
  protan: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deutan: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  tritan: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039],
  ],
};

export function simulateCvd(rgb: RGB, type: CvdType): RGB {
  const lin = rgb.map(srgbToLinear);
  const m = M[type];
  return m.map((row) =>
    clamp01(linearToSrgb(clamp01(row[0] * lin[0] + row[1] * lin[1] + row[2] * lin[2]))),
  ) as RGB;
}
