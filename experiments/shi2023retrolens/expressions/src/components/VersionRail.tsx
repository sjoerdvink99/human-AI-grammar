/**
 * Version history for the route state: route_1 → route_2 (per round) → route_3.
 * The design's process 5 loop ends in an earlier state, so earlier rounds are
 * kept and can be compared side by side or reverted to.
 */
import type { System } from '../state/store';

export function VersionRail({ sys }: { sys: System }) {
  const { state, comparedVersion } = sys;
  if (!state.routeVersions.length) return null;

  return (
    <div className="version-rail">
      <span className="rail-label">versions</span>
      {state.routeVersions.map((v) => {
        const isCurrent = state.route_2 === v.route || state.route_3 === v.route;
        return (
          <span key={v.key} className={`version ${isCurrent ? 'current' : ''}`}>
            <button type="button" className="link" onClick={() => sys.revertTo(v.key)} title={v.origin}>
              {v.identifier}
              {v.identifier === 'route_2' ? `·r${v.round}` : ''}
            </button>
            <button
              type="button"
              className={`link small ${comparedVersion?.key === v.key ? 'on' : ''}`}
              onClick={() => sys.compareVersion(comparedVersion?.key === v.key ? null : v.key)}
            >
              compare
            </button>
          </span>
        );
      })}
    </div>
  );
}
