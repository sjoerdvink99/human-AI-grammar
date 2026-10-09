// Process 9: (scene_1 + cameras_1* + producer_rules_1) -> [tool_1 select] -> active_camera_2 -> [tool_1 translate] -> producer_view_2
import type { AppContext, Mode } from '../context';
import { el, section, slider, select, checkbox } from '../ui';
import { ruleBasedCut, ProducerRules, DEFAULT_RULES, SceneThing } from '../multicam';
import type { MultiCamPanel } from './multicam_panel';

export function rulesMode(ctx: AppContext, wall: MultiCamPanel): Mode {
  const rules: ProducerRules = { ...DEFAULT_RULES };
  const info = el('div', { class: 'mono small' });
  const record = el('pre', { class: 'mono small record' });
  const showRules = () => (record.textContent = JSON.stringify(rules, null, 1));
  showRules();
  const subjects = ctx.sim.objects.filter((o) => o.kind !== 'marker').map((o) => [o.id, o.name] as [string, string]);

  return {
    key: 'rules',
    label: 'Rule producer',
    processes: 'P9',
    hint: 'Automatic: the producer rules decide when to cut and to which camera.',
    orbitLeft: true,
    showLiveCamera: false,
    showRigs: true,
    mount(side) {
      wall.programLabel.textContent = 'producer_view_2';
      ctx.aimedRigs = ctx.rigs.map((r) => ({ ...r }));
      wall.onMonitorClick = null;
      ctx.cut = { ...ctx.cut, since: ctx.sim.time };
      side.append(
        wall.el,
        section(
          'Producer rules',
          select<ProducerRules['strategy']>(
            'Strategy',
            [
              ['most-visible', 'Camera that sees the most objects'],
              ['frontal', 'Camera facing the subject'],
              ['cycle', 'Cycle through cameras'],
              ['random', 'Random camera'],
            ],
            rules.strategy,
            (v) => ((rules.strategy = v), showRules()),
          ).row,
          select('Subject (for "facing")', subjects, rules.subject, (v) => ((rules.subject = v), showRules())).row,
          slider('Minimum shot', 0.5, 15, 0.5, rules.minShot, (v) => ((rules.minShot = v), showRules()), undefined, ' s').row,
          slider('Maximum shot', 1, 30, 0.5, rules.maxShot, (v) => ((rules.maxShot = v), showRules()), undefined, ' s').row,
          checkbox('Avoid jump cuts (< 30° change)', rules.avoidJumpCuts, (v) => ((rules.avoidJumpCuts = v), showRules())).row,
          info,
          el('details', {}, el('summary', {}, 'producer_rules record'), record),
        ),
      );
    },
    update() {
      const things: SceneThing[] = ctx.sim.objects
        .filter((o) => o.kind !== 'marker')
        .map((o) => ({ id: o.id, position: [o.root.position.x, o.kind === 'person' ? 1.3 : o.height / 2, o.root.position.z], heading: o.kind === 'person' ? o.heading : undefined }));
      ctx.cut = ruleBasedCut(ctx.rigs, things, { ...rules, maxShot: Math.max(rules.maxShot, rules.minShot) }, ctx.cut, ctx.sim.time);
      info.textContent = `active_camera: ${ctx.rigs[ctx.cut.active].name} · shot ${(ctx.sim.time - ctx.cut.since).toFixed(1)} s`;
    },
    render() {
      wall.render();
    },
  };
}
