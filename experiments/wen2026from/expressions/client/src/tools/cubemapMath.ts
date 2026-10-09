// Pure projection math for [tool_1 translate] skybox_hdr → skybox_cubemap.

/** three.js CubeTexture face order. */
export const FACES = ['px', 'nx', 'py', 'ny', 'pz', 'nz'] as const;
export type Face = (typeof FACES)[number];

/**
 * Direction for a texel on a cube face (OpenGL cube-map convention).
 * a, b ∈ [-1, 1]: a grows to the right, b grows downward in the face image.
 */
export function faceDirection(face: Face, a: number, b: number): [number, number, number] {
  switch (face) {
    case 'px': return [1, -b, -a];
    case 'nx': return [-1, -b, a];
    case 'py': return [a, 1, b];
    case 'ny': return [a, -1, -b];
    case 'pz': return [a, -b, 1];
    case 'nz': return [-a, -b, -1];
  }
}

/**
 * Direction → equirectangular coordinates in [0,1]². u = 0.5 is straight ahead (−z, the default
 * three.js camera direction), v = 0 is the zenith, v = 0.5 the horizon.
 */
export function directionToEquirect(x: number, y: number, z: number): [number, number] {
  const len = Math.hypot(x, y, z) || 1;
  const lon = Math.atan2(x, -z); // 0 ahead, +π/2 to the right
  const lat = Math.asin(Math.max(-1, Math.min(1, y / len)));
  return [0.5 + lon / (2 * Math.PI), 0.5 - lat / Math.PI];
}
