import type { Analytics, Session, VizKey } from '../../../server/types.ts';
import { PriorityChart } from './PriorityChart.tsx';
import { WardMap } from './WardMap.tsx';
import { Sociogram } from './Sociogram.tsx';
import { CommNetwork } from './CommNetwork.tsx';

export const VIZ_KEYS: VizKey[] = ['priority_chart', 'ward_map', 'sociogram', 'communication_network'];

export const VIZ_HELP: Record<VizKey, string> = {
  priority_chart: 'Time students spent at the primary and secondary patient, alone or together (from positions).',
  ward_map: 'Where each student stood (small dots) and where they spoke (ringed dots).',
  sociogram: 'Who spoke to whom: speaker → teammate within 2.5 m and facing them. Node size = speaking time.',
  communication_network: 'Communication codes assigned to utterances; links = codes in the same 30-second window.',
};

export function Viz({ k, a, session }: { k: VizKey; a: Analytics; session: Session }) {
  switch (k) {
    case 'priority_chart':
      return <PriorityChart a={a} session={session} />;
    case 'ward_map':
      return <WardMap a={a} session={session} />;
    case 'sociogram':
      return <Sociogram a={a} session={session} />;
    case 'communication_network':
      return <CommNetwork a={a} />;
  }
}
