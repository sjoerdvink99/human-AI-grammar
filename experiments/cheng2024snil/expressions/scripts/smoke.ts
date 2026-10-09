import { loadGame } from '../server/tools/tool1_game.ts';
import { runStory, reviseDescriptions } from '../server/pipeline.ts';
const g = loadGame('g1');
console.log(g.metadata.finalScore, g.metadata.periodScores, g.box_scores.map(b=>`${b.player} ${b.PTS}`).join(', '));
const { news } = await runStory('g1', process.argv[2] ?? 'Marcus Vell took over the fourth quarter with his three-point shooting', (t) => console.log(`[${t.ms}ms] ${t.step} -> ${t.output}:`, JSON.stringify(t.data).slice(0, 300)));
for (const e of news.episodes) console.log('\n#', e.title, '|', e.description, '\n  ', e.text, '\n  ', JSON.stringify(e.fact), e.chart.kind, JSON.stringify(e.table.rows).slice(0,200), e.warnings);
const r = await reviseDescriptions(news, { ep1: 'Marcus Vell outscored Jalen Price in points over the whole game.' }, (t) => console.log('P5', t.step, JSON.stringify(t.data).slice(0, 200)));
console.log(r.version, r.episodes[0].text, r.episodes[0].chart.kind, JSON.stringify(r.episodes[0].table.rows));
