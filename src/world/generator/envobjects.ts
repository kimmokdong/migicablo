// Stage f — EnvObjects for the world-reaction system. Puddles in shallows / low ground, crystals at crystal props,
// heat vents on rock, spore pods on grass, rubble at rubble props, braziers at brazier props, dry brush on grass, mana
// conduits at rune / obelisk / core spots. Density scales with the pattern and the weather.
import type { Rng } from '../../core/rng';
import { EnvTag, Surface, Walk, type EnvObjectKind, type Weather } from '../types';
import { TAU } from './dmath';
import type { Gen } from './plan';
import { hAt } from './pois';
import { arenaPoint } from './sealArenas';

const TAGS: Record<EnvObjectKind, number> = {
  puddle: EnvTag.Wet | EnvTag.Conductive,
  crystal: EnvTag.Reflective | EnvTag.Conductive | EnvTag.Destructible,
  heatVent: EnvTag.Heat,
  sporePod: EnvTag.Corrosive | EnvTag.Flammable | EnvTag.Destructible,
  rubble: EnvTag.Pullable | EnvTag.Destructible,
  brazier: EnvTag.Heat | EnvTag.Flammable,
  dryBrush: EnvTag.Flammable,
  manaConduit: EnvTag.ManaActive | EnvTag.Conductive,
};
const WEATHER_MUL: Partial<Record<Weather, Partial<Record<EnvObjectKind, number>>>> = {
  rain: { puddle: 1.8, dryBrush: 0.3, sporePod: 1.3 }, heatWave: { puddle: 0.4, heatVent: 1.6, dryBrush: 1.7 },
  coldSnap: { heatVent: 0.6, puddle: 1.2 }, gale: { dryBrush: 1.5 }, fog: { sporePod: 1.4 }, manaStorm: { manaConduit: 1.6 },
  crystalResonance: { crystal: 1.2, manaConduit: 1.3 }, dimensionalRift: { manaConduit: 1.4 },
};
const CAP = 200;

export function placeEnvObjects(g: Gen, rng: Rng, weather: Weather): void {
  const out = g.envObjects, { n, half, walk, surface, region, keep } = g, P = g.plan.params;
  const mul = (k: EnvObjectKind) => WEATHER_MUL[weather]?.[k] ?? 1;
  const taken: Array<[number, number, number]> = [];
  const add = (kind: EnvObjectKind, x: number, z: number, r: number, nodeId: number) => {
    if (out.length >= CAP) return false;
    for (const [tx, tz, tr] of taken) { const dx = tx - x, dz = tz - z; if (dx * dx + dz * dz < (tr + r) * (tr + r) * 0.5) return false; }
    taken.push([x, z, r]);
    out.push({ id: out.length, kind, x: r3(x), y: r3(hAt(g, x, z)), z: r3(z), r: r3(r), tags: TAGS[kind], nodeId });
    return true;
  };
  // 일반 장식보다 먼저 예약해 날씨나 개수 상한에 관계없이 반응 지점을 보장한다.
  for (const p of g.pois) {
    const kind = p.arena?.kind;
    if (kind === 'prism') {
      for (let i = 0; i < 3; i++) {
        const { x, z } = arenaPoint(p, i * TAU / 3, 6.7);
        add('crystal', x, z, 2.2, p.nodeId);
      }
    } else if (kind === 'flood') {
      for (let i = 0; i < 4; i++) {
        const { x, z } = arenaPoint(p, i * TAU / 4, 5.2);
        const r = 3.2;
        add('puddle', x, z, r, p.nodeId);
        for (let j = -4; j <= 4; j++) for (let k = -4; k <= 4; k++) {
          const cx = Math.floor(x + half) + k, cz = Math.floor(z + half) + j;
          if (walk[cz * n + cx] === Walk.Open && (cx + 0.5 - half - x) ** 2 + (cz + 0.5 - half - z) ** 2 <= r * r)
            surface[cz * n + cx] = Surface.Water;
        }
      }
    }
  }
  // objects bound to props
  for (const p of g.props) {
    if (/^Crystal_(M|L)_/.test(p.module) && rng.chance(0.55 * mul('crystal'))) add('crystal', p.x, p.z, p.module.startsWith('Crystal_L') ? 3 : 2.2, p.nodeId);
    else if (/^Rubble_/.test(p.module) && rng.chance(0.7)) add('rubble', p.x, p.z, 2.4, p.nodeId);
    else if (p.module === 'Brazier_A' && rng.chance(0.5)) add('brazier', p.x, p.z, 1.6, p.nodeId);
    else if (/^(Obelisk_A|CoreEngine_A)/.test(p.module) && rng.chance(0.5 * mul('manaConduit'))) add('manaConduit', p.x, p.z, 1.6, p.nodeId);
  }
  // surface-driven objects: sample open cells
  const sample = (k: EnvObjectKind, want: number, okCell: (i: number) => boolean, r: [number, number]) => {
    want = Math.round(want * mul(k));
    for (let c = 0, t = 0; c < want && t < want * 40; t++) {
      const i = rng.int(0, n * n - 1);
      if (walk[i] !== Walk.Open || keep[i] >= 2 || !okCell(i)) continue;
      const x = (i % n) + 0.5 - half, z = Math.floor(i / n) + 0.5 - half;
      if (add(k, x, z, rng.range(r[0], r[1]), region[i])) c++;
    }
  };
  const nodeKind = (i: number) => (region[i] >= 0 ? g.plan.nodes[region[i]].kind : undefined);
  sample('puddle', 6 + P.weights.openRuins * 4, (i) => surface[i] === Surface.Water || (nodeKind(i) === 'basin' && g.floorDist[i] < -2) || surface[i] === Surface.Flagstone && rng.chance(0.08), [1.6, 3.2]);
  sample('heatVent', 2 + P.weights.canyon * 6, (i) => surface[i] === Surface.Rock || nodeKind(i) === 'canyon' || nodeKind(i) === 'highland', [1.4, 2]);
  sample('sporePod', 3 + P.weights.crystalDense * 2 + P.weights.splitIsles * 2, (i) => surface[i] === Surface.Grass && g.floorDist[i] > -1, [1.2, 1.8]);
  sample('dryBrush', 4 + P.weights.openRuins * 3, (i) => (surface[i] === Surface.Grass || surface[i] === Surface.Dirt) && g.floorDist[i] > 0, [2, 3.5]);
  sample('manaConduit', 2, (i) => surface[i] === Surface.Rune || surface[i] === Surface.CrystalGround, [1.4, 1.8]);
}
const r3 = (v: number) => Math.round(v * 1000) / 1000;
