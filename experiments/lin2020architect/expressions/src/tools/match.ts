// P1 [tool_2 match]: object_class + proxy_library -> proxy_recommendations*
import type { ObjectClass, Plane, ProxyAsset } from '../../shared/types.ts';

const VERTICAL: ObjectClass[] = ['wall', 'door', 'window', 'screen'];

export function matchProxies(objectClass: ObjectClass, library: ProxyAsset[], plane?: Plane): ProxyAsset[] {
  const scored = library
    .map((a) => {
      let s = 0;
      const idx = a.fits.indexOf(objectClass);
      if (idx >= 0) s += 10 - idx; // earlier in `fits` = better fit
      else if (a.fits.includes('other')) s += 1;
      // orientation compatibility with the extracted plane
      if (plane) {
        const verticalAsset = a.fits.some((f) => VERTICAL.includes(f));
        if ((plane.orientation === 'vertical') === verticalAsset) s += 0.5;
      }
      return { a, s };
    })
    .filter((x) => x.s >= 1)
    .sort((x, y) => y.s - x.s);
  return scored.map((x) => x.a);
}
