import { describe, expect, it } from 'vitest';
import { cameraBasis, pickGround, project, renderScene, renderObject } from '../shared/render';
import { DEFAULT_CAMERA, defaultScene, makeObject, placeObjects, addGeneratedObject } from '../shared/scene';
import { decomposeScene, projectFootprints, matchSegments, selectSegmentsInRegion, assignLayers } from '../shared/project';
import { keyframesToPath, executePath } from '../shared/animate';
import { extractSvg, sanitizeSvg, validateSvg, iou, svgIds } from '../shared/svg';
import { OPERATIONS, compactForModel } from '../server/prompts';

describe('renderer', () => {
  it('projects the camera target to the view centre', () => {
    const b = cameraBasis(DEFAULT_CAMERA);
    const [x, y, z] = project(b, DEFAULT_CAMERA.target);
    expect(x).toBeCloseTo(256);
    expect(y).toBeCloseTo(256);
    expect(z).toBeCloseTo(DEFAULT_CAMERA.distance);
  });
  it('picks the ground point under the centre', () => {
    const cam = { ...DEFAULT_CAMERA, target: [1, 0, 2] as [number, number, number] };
    const p = pickGround(cam, 256, 256)!;
    expect(p[0]).toBeCloseTo(1);
    expect(p[2]).toBeCloseTo(2);
  });
  it('renders every object with data-object-id', () => {
    const scene = defaultScene();
    const svg = renderScene(scene, DEFAULT_CAMERA);
    for (const o of scene.objects) expect(svg).toContain(`data-object-id="${o.id}"`);
    expect(validateSvg(svg)).toBeNull();
  });
  it('renders textures as clipped images', () => {
    const o = { ...makeObject('box'), texture: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="red"/></svg>' };
    const svg = renderScene({ objects: [o] }, DEFAULT_CAMERA);
    expect(svg).toContain('<image href="data:image/svg+xml');
    expect(renderObject(o)).not.toContain('<image');
  });
});

describe('P1 placeObjects', () => {
  it('moves selection to the snapped point and retargets camera', () => {
    const scene = { objects: [makeObject('box', [0, 0, 0])] };
    const id = scene.objects[0].id;
    const r = placeObjects(scene, DEFAULT_CAMERA, [id], [3.1, 0, -2.05]);
    expect(r.scene.objects[0].position).toEqual([3, 0, -2]);
    expect(r.camera.target[0]).toBe(3);
  });
  it('avoids overlapping other objects', () => {
    const a = makeObject('box', [0, 0, 0]);
    const b = makeObject('box', [5, 0, 0]);
    const r = placeObjects({ objects: [a, b] }, DEFAULT_CAMERA, [b.id], [0, 0, 0]);
    expect(r.scene.objects[1].position[0]).toBeGreaterThanOrEqual(1.5);
  });
});

describe('P7 projection and matching', () => {
  it('projects objects into the frame and matches segments by overlap', () => {
    const scene = defaultScene();
    const proj = projectFootprints(decomposeScene(scene), DEFAULT_CAMERA, undefined);
    expect(proj.length).toBe(scene.objects.length);
    const house = proj.find((p) => p.name === 'house')!;
    const segs = [
      { label: 'cottage', elementIds: ['a'], bbox: house.bbox },
      { label: 'sky', elementIds: ['b'], bbox: { x: 0, y: 0, w: 512, h: 100 } },
    ];
    const m = matchSegments(proj, segs);
    expect(m.find((x) => x.objectId === house.objectId)?.segment.label).toBe('cottage');
  });
  it('selects segments inside a region', () => {
    const segs = [
      { label: 'a', elementIds: ['a'], bbox: { x: 10, y: 10, w: 20, h: 20 } },
      { label: 'b', elementIds: ['b'], bbox: { x: 300, y: 300, w: 50, h: 50 } },
    ];
    expect(selectSegmentsInRegion(segs, { x: 0, y: 0, w: 100, h: 100 }).map((s) => s.label)).toEqual(['a']);
    expect(iou(segs[0].bbox, segs[0].bbox)).toBe(1);
  });
});

describe('P17 assignLayers', () => {
  it('produces k non-empty layers ordered far to near', () => {
    const layers = assignLayers({ sky: 1, hill: 0.7, tree: 0.3, flower: 0.05 }, 3);
    expect(layers).toHaveLength(3);
    expect(layers.every((l) => l.length)).toBe(true);
    expect(layers[0]).toContain('sky');
    expect(layers[2]).toContain('flower');
  });
});

describe('P18 / P19 tools', () => {
  it('adds a generated object as a textured billboard', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 512"></svg>';
    const { scene, id } = addGeneratedObject({ objects: [] }, DEFAULT_CAMERA, svg, 'sign');
    const o = scene.objects.find((x) => x.id === id)!;
    expect(o.kind).toBe('billboard');
    expect(o.size[0]).toBeCloseTo(1);
  });
  it('interpolates keyframes and renders frames', () => {
    const path = keyframesToPath([{ azimuth: 0, elevation: 20, distance: 10, frames: 4 }, { azimuth: 90, elevation: 20, distance: 10, frames: 4 }], DEFAULT_CAMERA);
    expect(path).toHaveLength(5);
    expect(path[2].azimuth).toBeCloseTo(45);
    expect(executePath(defaultScene(), path)).toHaveLength(5);
  });
});

describe('svg validation and prompts', () => {
  it('extracts and sanitises svg', () => {
    const raw = 'Here:\n```svg\n<svg viewBox="0 0 10 10"><script>x()</script><rect onclick="x()" width="1" height="1"/><image href="http://evil/x.png"/></svg>\n```';
    const svg = sanitizeSvg(extractSvg(raw)!);
    expect(svg).not.toMatch(/script|onclick|evil/);
    expect(svg).toContain('xmlns=');
  });
  it('rejects truncated output', () => {
    expect(validateSvg('<svg viewBox="0 0 1 1"><g>')).toBeTruthy();
  });
  it('validates segmentation ids against the image', () => {
    const svg = '<svg viewBox="0 0 10 10"><rect id="sky"/><rect id="tree"/></svg>';
    const out = OPERATIONS['model_3/extract'].parse('{"segments":[{"label":"tree","elementIds":["tree","ghost"],"bbox":{"x":1,"y":1,"w":2,"h":2}},{"label":"x","elementIds":["nope"]}]}', { svg });
    expect(out.segments).toHaveLength(1);
    expect(out.segments[0].elementIds).toEqual(['tree']);
    expect(svgIds(svg).has('sky')).toBe(true);
  });
  it('keeps the original intact when composing inpaint and expand outputs', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512"><rect id="bg" width="512" height="512" fill="blue"/></svg>';
    const patch = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><circle id="sun" cx="10" cy="10" r="5"/></svg>';
    const inp = OPERATIONS['model_1/modify-region'].parse(patch, { svg, mask: [{ x: 0, y: 0, w: 50, h: 50 }] }).svg;
    expect(inp).toContain('id="bg"');
    expect(inp).toContain('clip-path=');
    const exp = OPERATIONS['model_4/expand'].parse(patch, { svg }).svg;
    expect(exp).toContain('viewBox="0 0 768 768"');
    expect(exp).toContain('id="original"');
  });
  it('strips embedded textures from model inputs', () => {
    expect(compactForModel('<image href="data:image/svg+xml,AAAA"/>')).toContain('#omitted');
  });
});
