// Stage a — structural pattern blend. One dominant pattern (0.5–0.8) + one secondary take (almost) all the weight; the
// remaining patterns may keep a small trace. Every numeric knob used later is the weight-blend of the presets below, so
// a "crystalDense + canyon" world really is a crystal maze with some ridge walls, not a re-skinned plaza map.
import type { Rng } from '../../core/rng';
import type { NodeKind, StructuralPattern } from '../types';
import type { OutlineKind, PatternParams } from './plan';

export const PATTERNS: StructuralPattern[] = ['centralPlaza', 'splitIsles', 'canyon', 'openRuins', 'crystalDense'];

type Preset = Omit<PatternParams, 'weights' | 'dominant' | 'secondary' | 'outline' | 'linkWidth' | 'kindWeights'> & {
  linkWidth: [number, number]; kindWeights: Partial<Record<NodeKind, number>>; outlines: Partial<Record<OutlineKind, number>>;
};

const PRESETS: Record<StructuralPattern, Preset> = {
  centralPlaza: {
    nodeCount: 15, islandTarget: 2.4, margin: 6, minVoid: 12, loopRatio: 0.45, elevAmp: 3.2, noiseAmp: 0.7, ridge: 0, ridgeAmp: 0,
    fillMaxEdge: 58, wallDensity: 0.45, crystalDensity: 0.3, pillarDensity: 1, rockDensity: 0.5, bridgePref: 0.75, linkWidth: [9, 13],
    kindWeights: { plaza: 1.2, ruinPlaza: 1.6, temple: 1.2, colonnade: 1.3, terrace: 1.2, crystalField: 0.8, highland: 0.7, shallows: 0.6, basin: 0.5, cliffEdge: 0.7, crossroads: 0.5 },
    outlines: { round: 3, elongated: 1.2, crescent: 0.8 },
  },
  splitIsles: {
    nodeCount: 15, islandTarget: 6, margin: 3.5, minVoid: 12, loopRatio: 0.5, elevAmp: 4.5, noiseAmp: 0.8, ridge: 0, ridgeAmp: 0,
    fillMaxEdge: 30, wallDensity: 0.35, crystalDensity: 0.4, pillarDensity: 0.8, rockDensity: 0.7, bridgePref: 0.85, linkWidth: [8, 11],
    kindWeights: { islet: 1, plaza: 0.8, ruinPlaza: 1, temple: 0.9, highland: 1.1, cliffEdge: 1.2, crystalField: 0.8, terrace: 0.7, shallows: 0.5, colonnade: 0.5 },
    outlines: { round: 2, ring: 1.6, clusters: 2, crescent: 1 },
  },
  canyon: {
    nodeCount: 15, islandTarget: 1.3, margin: 13, minVoid: 14, loopRatio: 0.35, elevAmp: 2.2, noiseAmp: 0.6, ridge: 1, ridgeAmp: 8,
    fillMaxEdge: 75, wallDensity: 0.25, crystalDensity: 0.3, pillarDensity: 0.5, rockDensity: 1.2, bridgePref: 0.5, linkWidth: [12, 16],
    kindWeights: { canyon: 3, crossroads: 1, terrace: 1, temple: 0.8, ruinPlaza: 0.7, highland: 0.6, shallows: 0.6, crystalField: 0.6, basin: 0.6 },
    outlines: { elongated: 3, round: 1.2 },
  },
  openRuins: {
    nodeCount: 16, islandTarget: 1.3, margin: 9, minVoid: 14, loopRatio: 0.6, elevAmp: 1.4, noiseAmp: 0.45, ridge: 0, ridgeAmp: 0,
    fillMaxEdge: 80, wallDensity: 1, crystalDensity: 0.25, pillarDensity: 1.2, rockDensity: 0.4, bridgePref: 0.6, linkWidth: [10, 14],
    kindWeights: { ruinPlaza: 3, colonnade: 1.4, temple: 1.2, plaza: 1, basin: 0.8, shallows: 0.7, terrace: 0.5, crossroads: 0.8, crystalField: 0.4 },
    outlines: { round: 2, elongated: 1.5, crescent: 1.2 },
  },
  crystalDense: {
    nodeCount: 15, islandTarget: 3, margin: 6, minVoid: 12, loopRatio: 0.45, elevAmp: 2.6, noiseAmp: 0.7, ridge: 0, ridgeAmp: 0,
    fillMaxEdge: 55, wallDensity: 0.2, crystalDensity: 1, pillarDensity: 0.4, rockDensity: 0.6, bridgePref: 0.55, linkWidth: [9, 12],
    kindWeights: { crystalField: 4, shallows: 1, basin: 0.8, highland: 0.8, temple: 0.6, ruinPlaza: 0.6, cliffEdge: 0.5, terrace: 0.5 },
    outlines: { round: 1.6, ring: 1.4, crescent: 1.2, elongated: 1 },
  },
};

export function rollPatterns(rng: Rng, force?: Partial<Record<StructuralPattern, number>>): PatternParams {
  const weights = { centralPlaza: 0, splitIsles: 0, canyon: 0, openRuins: 0, crystalDense: 0 } as Record<StructuralPattern, number>;
  let dominant: StructuralPattern, secondary: StructuralPattern;
  if (force) {
    let tot = 0; for (const p of PATTERNS) tot += force[p] ?? 0;
    for (const p of PATTERNS) weights[p] = (force[p] ?? 0) / (tot || 1);
    const sorted = [...PATTERNS].sort((a, b) => weights[b] - weights[a] || PATTERNS.indexOf(a) - PATTERNS.indexOf(b));
    dominant = sorted[0]; secondary = sorted[1];
  } else {
    dominant = rng.pick(PATTERNS);
    secondary = rng.pick(PATTERNS.filter((p) => p !== dominant));
    const d = rng.range(0.5, 0.8);
    const trace = rng.chance(0.4) ? rng.range(0.03, 0.08) : 0;
    weights[dominant] = d; weights[secondary] = 1 - d - trace;
    if (trace > 0) weights[rng.pick(PATTERNS.filter((p) => p !== dominant && p !== secondary))] = trace;
  }
  const blend = (f: (p: Preset) => number) => { let v = 0; for (const p of PATTERNS) v += weights[p] * f(PRESETS[p]); return v; };
  // outline: mostly the dominant pattern's preference, sometimes the secondary's
  const op = PRESETS[rng.chance(0.75) ? dominant : secondary].outlines;
  const outlineKinds = Object.keys(op) as OutlineKind[];
  const outline = rng.weighted(outlineKinds, (k) => op[k] ?? 0);
  const kindWeights: Partial<Record<NodeKind, number>> = {};
  for (const p of PATTERNS) for (const [k, w] of Object.entries(PRESETS[p].kindWeights) as [NodeKind, number][]) {
    kindWeights[k] = (kindWeights[k] ?? 0) + w * weights[p];
  }
  return {
    weights, dominant, secondary, outline,
    nodeCount: Math.round(blend((p) => p.nodeCount)),
    islandTarget: Math.max(1, Math.round(blend((p) => p.islandTarget) + rng.range(-0.4, 0.4))),
    margin: blend((p) => p.margin), minVoid: blend((p) => p.minVoid), loopRatio: blend((p) => p.loopRatio),
    elevAmp: blend((p) => p.elevAmp), noiseAmp: blend((p) => p.noiseAmp),
    ridge: blend((p) => p.ridge), ridgeAmp: PRESETS.canyon.ridgeAmp * rng.range(0.8, 1.15),
    fillMaxEdge: blend((p) => p.fillMaxEdge), wallDensity: blend((p) => p.wallDensity), crystalDensity: blend((p) => p.crystalDensity),
    pillarDensity: blend((p) => p.pillarDensity), rockDensity: blend((p) => p.rockDensity), bridgePref: blend((p) => p.bridgePref),
    linkWidth: [blend((p) => p.linkWidth[0]), blend((p) => p.linkWidth[1])],
    kindWeights,
  };
}
