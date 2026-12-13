// npm run balance:progress -- --runs 4. 같은 맵의 무연구 순례에서 추가 융합을 막으려면 --one을 붙인다.
// 이전 시험과 같은 생성 맵·첫 번째 후보·봉인 우선 이동·진화 보류 전략을 쓴다.
import { createSim } from '../../src/sim/sim';
import { generateWorld } from '../../src/world';
import { RESEARCH, researchIds, type Research } from '../../src/data/research';
import { botInput, botObserve, createBot, createCardBot, resolveOffer, scoreCard } from './bots';
import { writeFileSync, mkdirSync, renameSync } from 'node:fs';
import { signature, root } from './measureSpells';

const full: Research = Object.fromEntries(researchIds.map(id => [id, RESEARCH[id].costs.length]));
const arg = process.argv.indexOf('--runs');
const runs = arg < 0 ? 4 : Number(process.argv[arg + 1]);
if (!Number.isInteger(runs) || runs < 1 || runs > 500) throw Error('시험 맵 수는 1~500 사이의 정수입니다.');
const hash = signature();
const one = process.argv.includes('--one');

function play(n: number, difficulty: 0 | 1 | 2, trained: boolean) {
  const seed = 'level-test-' + n;
  const sim = createSim({ seed, world: generateWorld(seed), difficulty, characterId: 'emberPilgrim',
    chooseStarter: true, research: trained ? full : undefined });
  const starter = sim.starterChoices[0];
  if (!sim.chooseStarter(starter)) throw Error('시작 마법 누락');
  const mover = createBot(sim, 'objective', seed), picker = createCardBot('no-evolve', seed);
  const snapshot = () => ({
    seconds: Math.round(sim.time), level: sim.player.level,
    fusions: sim.player.spells.filter(s => s.tier >= 3).length,
    spells: sim.player.spells.map(s => s.id + '@' + s.level), passives: sim.player.passives.map(p => p.id + '@' + p.level),
  });
  const fusions: { id: string; seconds: number; level: number }[] = [];
  const levels: number[] = [];
  let boss: ReturnType<typeof snapshot> | null = null;
  let guard = 0;
  const input = { moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false };
  for (let i = 0; i < 60 * 60 * 21 && !sim.ctx.progress.runOver && sim.player.alive;) {
    if (sim.pendingOffer) {
      if (one && fusions.length && sim.pendingOffer.cards.some(c => c.kind === 'fuse')) {
        const choices = sim.pendingOffer.cards.filter(c => c.kind !== 'fuse' && c.kind !== 'evolve');
        choices.sort((a,b) => scoreCard(picker, sim, b) - scoreCard(picker, sim, a));
        if (choices.length) sim.chooseOffer(choices[0].key);
        else sim.skipOffer();
      } else resolveOffer(picker, sim, false);
      if (++guard > 30) throw Error(seed + ' 카드 처리 중단');
    } else {
      guard = 0;
      sim.step(botInput(mover, sim, input));
      if (++i % 18000 === 0) levels.push(sim.player.level);
    }
    const events = sim.drainEvents();
    botObserve(mover, events);
    for (const e of events) if (e.t === 'spellChange' && e.change === 'fuse') {
      fusions.push({ id: e.spellId, seconds: Math.round(sim.time), level: sim.player.level });
    }
    if (!boss && sim.bossActive) boss = snapshot();
  }
  const outcome = sim.ctx.progress.bossDefeated ? '승리' : !sim.player.alive ? '사망' : '시간 제한';
  return { seed, difficulty, trained, starter, levels, boss, fusions, end: snapshot(), outcome,
    kills: sim.stats.kills, seals: sim.sealsActivated, collected: sim.player.shards };
}

const results: ReturnType<typeof play>[] = [];
for (let i = 0; i < runs; i++) for (const difficulty of [0, 1, 2] as const) {
  for (const trained of [false, true]) {
    if (one && (trained || difficulty !== 0)) continue;
    const r = play(i, difficulty, trained);
    results.push(r);
    console.log(r.seed, difficulty, trained ? '연구 완료' : '연구 전', r.starter, '보스', r.boss?.level ?? '-',
      '융합', r.boss?.fusions ?? '-', r.outcome, r.end.seconds);
  }
}
if (signature() !== hash) throw Error('진행 중 전투 규칙이 변경되었습니다.');
const dir = root + '/' + hash;
mkdirSync(dir, { recursive: true });
const out = dir + (one ? '/one-' : '/progression-') + runs + '.json';
writeFileSync(out + '.tmp', JSON.stringify({ hash, runs, results }, null, 2));
renameSync(out + '.tmp', out);
console.log(out);
