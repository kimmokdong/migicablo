// Stage d — set-piece dressing. Structural modules (stair chains, bridge chains) first, then per-node recipes chosen by
// node kind, link dressing, filler scatter, and the island edges (cliff chunks, roots, island undersides, floating
// debris, distant isles). Every placement goes through placer.place(): no overlaps, link corridors / arenas / decks stay
// clear, footprints must sit on near-level ground, colliders come from the manifest specs.
import type { Rng } from '../../core/rng';
import { ARENA_RADII, Walk } from '../types';
import { family, has, heightOf } from './catalogue';
import { PI, TAU, clamp, dcos, dsin, len, yawTo } from './dmath';
import type { GNode, Gen } from './plan';
import { keepDisc, keepSegment, place, type PlaceOpts } from './placer';
import { landAt } from './raster';

const pickAvail = (rng: Rng, names: string[]): string | undefined => { const a = names.filter(has); return a.length ? rng.pick(a) : undefined; };
const at = (n: GNode, a: number, r: number): [number, number] => [n.x + dsin(a) * r, n.z + dcos(a) * r];
/** Direction a points "south" (toward the default camera, +Z). */
const south = (a: number) => dcos(a) > 0.42;
function nearLink(n: GNode, a: number, tol: number): boolean {
  for (const d of n.linkDirs) { let e = Math.abs(a - d) % TAU; if (e > PI) e = TAU - e; if (e < tol) return true; }
  return false;
}
function P(g: Gen, rng: Rng, name: string | undefined, x: number, z: number, rot: number, sc: number, nodeId: number, o: PlaceOpts = {}): number {
  if (!name) return -1;
  return place(g, rng, name, x, z, rot, sc, { nodeId, ...o });
}

// ---- keep-clear corridors ------------------------------------------------------------------------------------------
export function markCorridors(g: Gen): void {
  const { nodes, links } = g.plan;
  for (const l of links) {
    const A = nodes[l.a], B = nodes[l.b];
    keepSegment(g, A.x, A.z, B.x, B.z, l.kind === 'bridge' ? 1.6 : 2.6, 1);
  }
}

// ---- stairs + bridges ------------------------------------------------------------------------------------------------
export function placeStructures(g: Gen, rng: Rng): void {
  const { nodes, links } = g.plan;
  for (const l of links) {
    const A = nodes[l.a], B = nodes[l.b], L = l.len, ux = (B.x - A.x) / L, uz = (B.z - A.z) / L;
    if (l.kind === 'stairs' && l.stairModule && l.s0 !== undefined && l.s1 !== undefined) {
      const lowIsA = A.elevation <= B.elevation, lo = lowIsA ? A : B;
      const dx = lowIsA ? ux : -ux, dz = lowIsA ? uz : -uz;           // uphill direction
      const n = l.stairN!, sc = l.stairScale!, run = 4 * sc, rise = 2 * sc;
      const tBot = lowIsA ? l.s0 : l.s1;
      const bx = A.x + ux * tBot * L, bz = A.z + uz * tBot * L;    // bottom edge point
      const rot = yawTo(-dx, -dz);
      for (let k = 0; k < n; k++) {
        const cx = bx + dx * run * (k + 0.5), cz = bz + dz * run * (k + 0.5);
        P(g, rng, l.stairModule, cx, cz, rot, sc, lowIsA ? l.a : l.b, { y: lo.elevation + rise * k, ground: 'any', overlap: true, deck: true, occupy: 2, shrink: 1 });
      }
      // flanking braziers at the top, plinths at the bottom
      const tx = bx + dx * run * n, tz = bz + dz * run * n, px = -dz, pz = dx, off = l.width / 2 + 1.4;
      for (const sgn of [-1, 1]) {
        P(g, rng, 'Brazier_A', tx + dx * 1.2 + px * off * sgn, tz + dz * 1.2 + pz * off * sgn, rot, 1, lowIsA ? l.b : l.a, { keepOk: 1 });
        if (rng.chance(0.6)) P(g, rng, pickAvail(rng, ['Plinth_A', 'PillarBroken_A']), bx - dx * 1.5 + px * (off + 0.6) * sgn, bz - dz * 1.5 + pz * (off + 0.6) * sgn, rng.range(0, TAU), 0.9, lo.id, { keepOk: 0 });
      }
    } else if (l.kind === 'bridge' && l.tA !== undefined && l.tB !== undefined && l.deck !== undefined) {
      const y = l.deck, rotF = yawTo(ux, uz), rotB = yawTo(-ux, -uz);
      const ax = A.x + ux * l.tA * L, az = A.z + uz * l.tA * L, bx = A.x + ux * l.tB * L, bz = A.z + uz * l.tB * L;
      const endL = 4.56, inLand = 1.4, tip = endL - inLand;
      const o: PlaceOpts = { y, ground: 'any', overlap: true, deck: true, occupy: 2, shrink: 0.95 };
      const hasEnd = has('BridgeEnd_A');
      if (hasEnd) {
        P(g, rng, 'BridgeEnd_A', ax + ux * (endL / 2 - inLand), az + uz * (endL / 2 - inLand), rotF, 1, l.a, o);
        P(g, rng, 'BridgeEnd_A', bx - ux * (endL / 2 - inLand), bz - uz * (endL / 2 - inLand), rotB, 1, l.b, o);
      }
      const sx = ax + ux * (hasEnd ? tip : -inLand), sz = az + uz * (hasEnd ? tip : -inLand);
      const span = (l.tB - l.tA) * L - (hasEnd ? 2 * tip : -2 * inLand);
      if (span > 0.6) {
        const segs = Math.max(1, Math.round(span / 8.04)), step = span / segs, sc = clamp(step / 8.04, 0.92, 1.2);
        const mid = Math.floor(segs / 2);
        for (let i = 0; i < segs; i++) {
          const name = segs >= 3 && i === mid && rng.chance(0.3) && has('Bridge_B') ? 'Bridge_A' : 'Bridge_A';
          P(g, rng, name, sx + ux * step * (i + 0.5), sz + uz * step * (i + 0.5), rng.chance(0.5) ? rotF : rotB, sc, l.a, o);
        }
      }
      // banners / braziers on both bridge heads
      const px = -uz, pz = ux;
      for (const [hx, hz, nid, dir] of [[ax, az, l.a, -1], [bx, bz, l.b, 1]] as const) {
        for (const sgn of [-1, 1]) {
          const x = hx + ux * dir * 2.5 + px * 3.4 * sgn, z = hz + uz * dir * 2.5 + pz * 3.4 * sgn;
          P(g, rng, rng.chance(0.5) ? 'Banner_C' : 'Brazier_A', x, z, rotF, 1, nid, { keepOk: 0, tol: 0.8 });
        }
      }
    }
  }
}

// ---- node recipes -------------------------------------------------------------------------------------------------------
type Recipe = (g: Gen, rng: Rng, n: GNode) => void;

const PILLARS = ['Pillar_A', 'Pillar_B', 'Pillar_C'], BROKEN = ['PillarBroken_A', 'PillarBroken_B', 'PillarBroken_C'], LOWBROKEN = ['PillarBroken_A', 'PillarBroken_B'];
const SLABS = ['FloorSlab_A', 'FloorSlab_B', 'FloorSlab_C'], RUBBLE = ['Rubble_A', 'Rubble_B', 'Rubble_C'];
const BOULDERS = ['Boulder_A', 'Boulder_B', 'Boulder_C', 'Boulder_D'], CRYS_S = ['Crystal_S_A', 'Crystal_S_B', 'Crystal_S_C'];
const CRYS_M = ['Crystal_M_A', 'Crystal_M_B', 'Crystal_M_C'], CRYS_L = ['Crystal_L_A', 'Crystal_L_B'];

function scatter(g: Gen, rng: Rng, n: GNode, names: string[], count: number, r0: number, r1: number, sc: [number, number], o: PlaceOpts = {}): void {
  for (let i = 0, tries = 0; i < count && tries < count * 6; tries++) {
    const a = rng.range(0, TAU), r = rng.range(r0, r1), [x, z] = at(n, a, r);
    if (P(g, rng, pickAvail(rng, names), x, z, rng.range(0, TAU), rng.range(sc[0], sc[1]), n.id, o) >= 0) i++;
  }
}
/** Ring of pillars; tall variants only away from the camera side and away from link mouths. */
function pillarRing(g: Gen, rng: Rng, n: GNode, R: number, spacing: number, tallFrac: number): void {
  const count = Math.max(4, Math.floor((TAU * R) / spacing)), a0 = rng.range(0, TAU);
  for (let k = 0; k < count; k++) {
    const a = a0 + (k / count) * TAU + rng.range(-0.05, 0.05);
    if (nearLink(n, a, (6.5 / R)) || rng.chance(0.18)) continue;
    const [x, z] = at(n, a, R + rng.range(-0.6, 0.6));
    const tall = !south(a) && rng.chance(tallFrac);
    const name = tall ? pickAvail(rng, PILLARS) : pickAvail(rng, south(a) ? LOWBROKEN : BROKEN);
    P(g, rng, name, x, z, rng.range(0, TAU), rng.range(0.92, 1.1), n.id, { tol: 0.7 });
  }
}
function linkMouthBraziers(g: Gen, rng: Rng, n: GNode, prob: number): void {
  for (const d of n.linkDirs) {
    if (!rng.chance(prob)) continue;
    const r = n.radius - 1.5, [mx, mz] = at(n, d, r), px = dcos(d), pz = -dsin(d);
    for (const sgn of [-1, 1]) P(g, rng, 'Brazier_A', mx + px * 3.8 * sgn, mz + pz * 3.8 * sgn, d, 1, n.id, { keepOk: 0 });
  }
}
function archOnMouth(g: Gen, rng: Rng, n: GNode, prob: number): void {
  for (const d of n.linkDirs) {
    if (!rng.chance(prob) || south(d)) continue;
    const [x, z] = at(n, d, n.radius + 0.5);
    P(g, rng, pickAvail(rng, ['Arch_A', 'Arch_B']), x, z, d + PI / 2 * 0, 1, n.id, { keepOk: 1, tol: 0.5, openFrac: 0.85 });
  }
}
/** A short wall fragment (+ optional vines) tangential to the node, giving partial cover. */
function wallFragment(g: Gen, rng: Rng, n: GNode, a: number, r: number, allowTall: boolean): void {
  const [x, z] = at(n, a, r);
  const tall = allowTall && !south(a);
  const name = rng.chance(0.15) ? (tall ? 'WallCorner_A' : 'Wall_A') : tall ? rng.weighted(['Wall_A', 'Wall_B', 'Wall_C'], (w) => (w === 'Wall_A' ? 2 : w === 'Wall_B' ? 1.3 : 0.6)) : 'Wall_A';
  const rot = a + rng.range(-0.3, 0.3);           // local X (wall length) tangential, face radial
  const idx = P(g, rng, name, x, z, rot, rng.range(0.9, 1.05), n.id, { tol: 0.7 });
  if (idx >= 0 && name !== 'Wall_A' && name !== 'WallCorner_A' && rng.chance(0.55)) {
    const p = g.props[idx], sc = p.scale, h = heightOf(name) * sc * 0.92;
    const side = rng.chance(0.5) ? 1 : -1, lx = rng.range(-2.2, 2.2) * sc, lz = 0.74 * sc * side;
    const c = dcos(p.rotY), s = dsin(p.rotY);
    P(g, rng, pickAvail(rng, ['Vine_A', 'Vine_B']), p.x + lx * c + lz * s, p.z - lx * s + lz * c, side > 0 ? p.rotY : p.rotY + PI, 1, n.id,
      { y: p.y + h, ground: 'any', overlap: true, occupy: 0, noColliders: true });
  }
}
function crystalCluster(g: Gen, rng: Rng, n: GNode, x: number, z: number, big: boolean): void {
  const camSide = dcos(yawTo(x - n.x, z - n.z)) > 0.42 && len(x - n.x, z - n.z) > 3;
  const hero = big && !camSide ? pickAvail(rng, CRYS_L) : pickAvail(rng, CRYS_M);
  if (P(g, rng, hero, x, z, rng.range(0, TAU), rng.range(0.85, 1.2), n.id, { tol: 0.9, sink: 0.15 }) < 0) return;
  const m = rng.int(2, 4), s = rng.int(3, 6);
  for (let i = 0; i < m; i++) { const a = rng.range(0, TAU), r = rng.range(2.2, 3.6); P(g, rng, pickAvail(rng, CRYS_M), x + dsin(a) * r, z + dcos(a) * r, rng.range(0, TAU), rng.range(0.6, 1.05), n.id, { tol: 0.9, sink: 0.12 }); }
  for (let i = 0; i < s; i++) { const a = rng.range(0, TAU), r = rng.range(1.6, 4.6); P(g, rng, pickAvail(rng, CRYS_S), x + dsin(a) * r, z + dcos(a) * r, rng.range(0, TAU), rng.range(0.7, 1.4), n.id, { tol: 1, sink: 0.08 }); }
  if (rng.chance(0.3)) P(g, rng, pickAvail(rng, ['CrystalFloat_A', 'CrystalFloat_B']), x, z, rng.range(0, TAU), rng.range(0.8, 1.3), n.id, { y: landHeight(g, x, z) + rng.range(4, 7), ground: 'any', overlap: true, occupy: 0, noColliders: true });
}
function landHeight(g: Gen, x: number, z: number): number {
  const s = g.s, half = g.half; let fx = clamp(x + half, 0, g.n - 0.001), fz = clamp(z + half, 0, g.n - 0.001);
  const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz, h = g.height;
  return (h[iz * s + ix] * (1 - tx) + h[iz * s + ix + 1] * tx) * (1 - tz) + (h[(iz + 1) * s + ix] * (1 - tx) + h[(iz + 1) * s + ix + 1] * tx) * tz;
}
/** Direction from the node centre toward its "back" (away from the links, preferring north = away from the camera). */
function backDir(n: GNode, rng: Rng): number {
  let best = 0, bs = -1e9;
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * TAU; let sc = -dcos(a) * 1.2;   // north bonus
    for (const d of n.linkDirs) { let e = Math.abs(a - d) % TAU; if (e > PI) e = TAU - e; sc += Math.min(e, 1.6) * 1.5; }
    sc += rng.range(0, 0.4);
    if (sc > bs) { bs = sc; best = a; }
  }
  return best;
}

const RECIPES: Partial<Record<GNode['kind'], Recipe>> = {
  plaza(g, rng, n) {
    const P0 = g.plan.params, hub = n.tags.includes('hub');
    pillarRing(g, rng, n, n.radius * (hub ? 0.9 : 0.86), hub ? 9.5 : 11, 0.45 * P0.pillarDensity);
    linkMouthBraziers(g, rng, n, 0.55);
    archOnMouth(g, rng, n, hub ? 0.35 : 0.2);
    scatter(g, rng, n, ['Banner_A', 'Banner_C'], hub ? 4 : 2, n.radius * 0.75, n.radius * 0.95, [0.95, 1.05]);
    scatter(g, rng, n, ['PillarFallen_A', 'PillarFallen_B'], hub ? 2 : 1, n.radius * 0.55, n.radius * 0.85, [0.9, 1.1]);
    scatter(g, rng, n, SLABS, Math.round(n.radius / 3.5), n.radius * 0.25, n.radius * 0.9, [0.55, 0.9], { occupy: 1 });
    if (hub) {
      const b = backDir(n, rng);
      for (const sgn of [-1, 1]) { const [x, z] = at(n, b + sgn * 0.35, n.radius * 0.78); P(g, rng, 'Statue_A', x, z, b + PI, 1.05, n.id); }
      const [ox, oz] = at(n, b, n.radius * 0.8); P(g, rng, 'Obelisk_A', ox, oz, b, 1.1, n.id);
    }
  },
  crossroads(g, rng, n) {
    linkMouthBraziers(g, rng, n, 0.7); archOnMouth(g, rng, n, 0.4);
    scatter(g, rng, n, LOWBROKEN, 3, n.radius * 0.7, n.radius + 1, [0.9, 1.1]);
    scatter(g, rng, n, ['Banner_A', 'Banner_C', 'Obelisk_B'], 2, n.radius * 0.7, n.radius, [0.9, 1.05]);
    scatter(g, rng, n, SLABS, 3, 2, n.radius * 0.8, [0.5, 0.8], { occupy: 1 });
  },
  ruinPlaza(g, rng, n) {
    const P0 = g.plan.params, k = Math.round((2 + P0.wallDensity * 3.5) * clamp(n.radius / 13, 0.7, 1.5));
    const a0 = rng.range(0, TAU);
    for (let i = 0; i < k; i++) {
      const a = a0 + (i / k) * TAU + rng.range(-0.35, 0.35);
      if (nearLink(n, a, 0.45)) continue;
      wallFragment(g, rng, n, a, n.radius * rng.range(0.55, 0.9), true);
    }
    scatter(g, rng, n, BROKEN, Math.round(2 + P0.pillarDensity * 2), n.radius * 0.5, n.radius * 0.95, [0.85, 1.1]);
    scatter(g, rng, n, ['PillarFallen_A', 'PillarFallen_B'], 1, n.radius * 0.4, n.radius * 0.8, [0.9, 1.1]);
    scatter(g, rng, n, RUBBLE, rng.int(2, 4), n.radius * 0.3, n.radius * 0.95, [0.7, 1.15]);
    scatter(g, rng, n, SLABS, Math.round(n.radius / 3), 1, n.radius * 0.9, [0.55, 0.95], { occupy: 1 });
    linkMouthBraziers(g, rng, n, 0.25);
  },
  temple(g, rng, n) {
    const b = backDir(n, rng), big = n.radius >= 15 && has('TempleFront_A');
    const name = big && rng.chance(0.6) ? 'TempleFront_A' : has('TempleRuin_A') ? 'TempleRuin_A' : 'TempleFront_A';
    const depth = name === 'TempleFront_A' ? 10.5 : 14.9;
    const [tx, tz] = at(n, b, n.radius - depth * 0.35);
    let ok = P(g, rng, name, tx, tz, b + PI, name === 'TempleRuin_A' ? clamp(n.radius / 16, 0.75, 1) : 1, n.id, { tol: 1.0, sink: 0.25, openFrac: 0.7, arenaOk: true });
    if (ok < 0) { const [x2, z2] = at(n, b, n.radius + 2); ok = P(g, rng, name, x2, z2, b + PI, 0.85, n.id, { tol: 1.2, sink: 0.3, ground: 'land', arenaOk: true }); }
    // colonnades lining the approach, statues + braziers at the steps
    const ax = dsin(b), az = dcos(b), px = az, pz = -ax;
    const lat = name === 'TempleFront_A' ? 12.5 : 10;
    for (const sgn of [-1, 1]) {
      const cx = n.x + px * lat * sgn - ax * 2, cz = n.z + pz * lat * sgn - az * 2;
      const southSide = dcos(yawTo(px * sgn, pz * sgn)) > 0.42;
      if (rng.chance(0.75)) P(g, rng, southSide ? 'Colonnade_B' : pickAvail(rng, ['Colonnade_A', 'Colonnade_B']), cx, cz, b + PI / 2, 1, n.id, { tol: 0.8 });
      const [sx, sz] = [n.x + ax * (n.radius * 0.45) + px * 7 * sgn, n.z + az * (n.radius * 0.45) + pz * 7 * sgn];
      P(g, rng, 'Brazier_A', sx, sz, b, 1, n.id);
      if (rng.chance(0.6)) P(g, rng, 'Statue_A', sx + px * 2.6 * sgn, sz + pz * 2.6 * sgn, b + PI, 1, n.id);
    }
    scatter(g, rng, n, SLABS, 4, 2, n.radius * 0.9, [0.6, 0.9], { occupy: 1 });
    scatter(g, rng, n, ['Banner_A', 'Banner_C'], 2, n.radius * 0.6, n.radius * 0.95, [1, 1]);
  },
  colonnade(g, rng, n) {
    const a = n.linkDirs.length ? n.linkDirs[0] : 0, ax = dsin(a), az = dcos(a), px = az, pz = -ax;
    const len2 = n.hl + 4;
    for (const sgn of [-1, 1]) {
      const southSide = dcos(yawTo(px * sgn, pz * sgn)) > 0.42;
      for (const t of len2 > 13 ? [-0.5, 0.5] : [0]) {
        const x = n.x + px * (n.hw - 1.2) * sgn + ax * t * 13.4, z = n.z + pz * (n.hw - 1.2) * sgn + az * t * 13.4;
        P(g, rng, southSide ? 'Colonnade_B' : pickAvail(rng, ['Colonnade_A', 'Colonnade_A', 'Colonnade_B']), x, z, a + PI / 2, 1, n.id, { tol: 0.8 });
      }
      P(g, rng, pickAvail(rng, ['Banner_A', 'Banner_C']), n.x + px * (n.hw + 0.8) * sgn, n.z + pz * (n.hw + 0.8) * sgn, a, 1, n.id);
    }
    scatter(g, rng, n, SLABS, 4, 1, n.radius * 0.8, [0.6, 0.9], { occupy: 1 });
    scatter(g, rng, n, ['PillarFallen_A', 'PillarFallen_B'], 1, n.radius * 0.4, n.radius, [0.9, 1.1]);
  },
  canyon(g, rng, n) {
    scatter(g, rng, n, BOULDERS, rng.int(2, 4), n.radius * 0.6, n.radius + 3, [0.8, 1.6], { tol: 1.4, sink: 0.25 });
    scatter(g, rng, n, RUBBLE, rng.int(1, 3), n.radius * 0.5, n.radius + 2, [0.8, 1.2], { tol: 1.2 });
    if (rng.chance(0.4)) scatter(g, rng, n, LOWBROKEN, 1, n.radius * 0.6, n.radius, [0.9, 1.1]);
    if (rng.chance(g.plan.params.crystalDensity)) { const [x, z] = at(n, rng.range(0, TAU), n.radius * 0.8); crystalCluster(g, rng, n, x, z, false); }
  },
  terrace(g, rng, n) {
    const b = backDir(n, rng);
    const [ox, oz] = at(n, b, n.radius * 0.7); P(g, rng, rng.chance(0.5) ? 'Obelisk_A' : 'Statue_A', ox, oz, b + PI, 1, n.id);
    scatter(g, rng, n, ['Plinth_A', 'Plinth_B', 'Obelisk_B'], 2, n.radius * 0.6, n.radius * 0.95, [0.9, 1.05]);
    scatter(g, rng, n, BROKEN, 2, n.radius * 0.6, n.radius * 0.95, [0.9, 1.1]);
    scatter(g, rng, n, ['Banner_A', 'Banner_C'], 1, n.radius * 0.7, n.radius * 0.95, [1, 1]);
    scatter(g, rng, n, SLABS, 3, 1, n.radius * 0.85, [0.55, 0.85], { occupy: 1 });
  },
  crystalField(g, rng, n) {
    const P0 = g.plan.params, k = Math.max(2, Math.round((1.5 + P0.crystalDensity * 3) * clamp(n.radius / 12, 0.7, 1.6)));
    const placed: Array<[number, number]> = [];
    for (let i = 0, t = 0; i < k && t < k * 8; t++) {
      const a = rng.range(0, TAU), r = rng.range(n.radius * 0.35, n.radius * 0.95), [x, z] = at(n, a, r);
      if (placed.some(([px, pz]) => len(px - x, pz - z) < 8)) continue;
      placed.push([x, z]); crystalCluster(g, rng, n, x, z, rng.chance(0.55)); i++;
    }
    // crystal "walls" (soft maze) in dense worlds
    if (P0.crystalDensity > 0.6 && n.radius >= 11) {
      const walls = rng.int(1, 3);
      for (let w = 0; w < walls; w++) {
        const a0 = rng.range(0, TAU), r = n.radius * rng.range(0.5, 0.75), span = rng.range(0.6, 1.1), steps = Math.round((span * r) / 2.6);
        for (let j = 0; j <= steps; j++) {
          const a = a0 + (j / Math.max(1, steps)) * span, [x, z] = at(n, a, r);
          P(g, rng, pickAvail(rng, j % 3 === 1 && !south(a) ? CRYS_L : CRYS_M), x, z, rng.range(0, TAU), rng.range(0.8, 1.15), n.id, { tol: 1, sink: 0.12 });
        }
      }
    }
    scatter(g, rng, n, ['Boulder_B', 'Boulder_D'], 2, n.radius * 0.5, n.radius, [0.8, 1.3], { tol: 1 });
  },
  shallows(g, rng, n) {
    scatter(g, rng, n, ['Boulder_B', 'Boulder_C', 'Boulder_D'], rng.int(3, 5), n.radius * 0.55, n.radius + 2, [0.7, 1.4], { tol: 1.2, sink: 0.2 });
    scatter(g, rng, n, CRYS_S, rng.int(2, 4), n.radius * 0.4, n.radius, [0.8, 1.3], { tol: 1 });
    if (rng.chance(0.5)) scatter(g, rng, n, LOWBROKEN, 1, n.radius * 0.5, n.radius, [0.9, 1.1]);
  },
  highland(g, rng, n) {
    scatter(g, rng, n, ['Boulder_A', 'Boulder_C'], rng.int(2, 4), n.radius * 0.5, n.radius + 2, [1.0, 1.8], { tol: 1.6, sink: 0.3 });
    const b = backDir(n, rng), [ox, oz] = at(n, b, n.radius * 0.6);
    P(g, rng, pickAvail(rng, ['Obelisk_A', 'Statue_A', 'Obelisk_B']), ox, oz, b + PI, 1, n.id, { tol: 1 });
    scatter(g, rng, n, BROKEN, 2, n.radius * 0.5, n.radius, [0.9, 1.1], { tol: 0.9 });
    if (rng.chance(0.5)) P(g, rng, 'CrystalFloat_A', n.x, n.z, rng.range(0, TAU), 1.2, n.id, { y: n.elevation + rng.range(7, 10), ground: 'any', overlap: true, occupy: 0, noColliders: true });
  },
  basin(g, rng, n) {
    scatter(g, rng, n, RUBBLE, rng.int(2, 4), n.radius * 0.4, n.radius, [0.8, 1.2], { tol: 1 });
    scatter(g, rng, n, SLABS, 4, 1, n.radius * 0.8, [0.6, 0.9], { occupy: 1, tol: 1 });
    scatter(g, rng, n, ['Brazier_A'], 1, n.radius * 0.3, n.radius * 0.6, [1, 1], { tol: 0.8 });
    scatter(g, rng, n, LOWBROKEN, 2, n.radius * 0.6, n.radius, [0.9, 1.1], { tol: 0.9 });
  },
  cliffEdge(g, rng, n) {
    // frame the view over the void with an arch on the coast-facing side
    const o = g.plan.outline, out = yawTo(n.x - o.cx, n.z - o.cz);
    if (!south(out)) { const [x, z] = at(n, out, n.radius * 0.85); P(g, rng, 'Arch_B', x, z, out + PI / 2, 1, n.id, { tol: 0.8, openFrac: 0.6 }); }
    scatter(g, rng, n, BOULDERS, 3, n.radius * 0.5, n.radius + 3, [0.9, 1.5], { tol: 1.3, sink: 0.25 });
    scatter(g, rng, n, ['Banner_A', 'Banner_C'], 1, n.radius * 0.5, n.radius * 0.9, [1, 1]);
    scatter(g, rng, n, BROKEN, 1, n.radius * 0.5, n.radius * 0.9, [0.9, 1.1]);
  },
  islet(g, rng, n) {
    P(g, rng, pickAvail(rng, ['Obelisk_A', 'Statue_A', 'Obelisk_B']), n.x + rng.range(-2, 2), n.z + rng.range(-2, 2), rng.range(0, TAU), 1, n.id, { tol: 0.9 });
    scatter(g, rng, n, BOULDERS, 3, n.radius * 0.5, n.radius + 2, [0.8, 1.4], { tol: 1.3, sink: 0.2 });
    if (rng.chance(0.5)) { const [x, z] = at(n, rng.range(0, TAU), n.radius * 0.6); crystalCluster(g, rng, n, x, z, false); }
  },
  secret(g, rng, n) {
    const b = backDir(n, rng);
    const [x, z] = at(n, b, n.radius * 0.55);
    P(g, rng, 'Plinth_B', x, z, b + PI, 1, n.id, { tol: 0.8 });
    for (const sgn of [-1, 1]) wallFragment(g, rng, n, b + sgn * 1.1, n.radius * 0.85, true);
    scatter(g, rng, n, ['Brazier_A'], 1, n.radius * 0.4, n.radius * 0.7, [1, 1]);
    P(g, rng, 'CrystalFloat_B', n.x, n.z, 0, 1, n.id, { y: n.elevation + 4.5, ground: 'any', overlap: true, occupy: 0, noColliders: true });
  },
  core(g, rng, n) {
    const b = backDir(n, rng);
    // ring gate framing the engine on the far side, obelisks + braziers around
    const [gx, gz] = at(n, b, Math.min(n.radius - 3, 13));
    P(g, rng, 'RingGate_A', gx, gz, b + PI, 1, n.id, { tol: 1.2, sink: 0.2, arenaOk: true, keepOk: 2, openFrac: 0.7 });
    for (let k = 0; k < 4; k++) {
      const a = b + PI / 4 + (k * PI) / 2, [x, z] = at(n, a, n.radius * 0.8);
      P(g, rng, south(a) ? 'Obelisk_B' : 'Obelisk_A', x, z, a + PI, 1, n.id, { arenaOk: !south(a), keepOk: 2 });
    }
    for (let k = 0; k < 6; k++) { const a = b + PI / 6 + (k * PI) / 3, [x, z] = at(n, a, ARENA_RADII[0]+2.4); P(g, rng, 'Brazier_A', x, z, a, 1, n.id, { keepOk: 2 }); }
    scatter(g, rng, n, ['Banner_A', 'Banner_C'], 2, n.radius * 0.85, n.radius + 1, [1, 1]);
  },
};

export function dressNodes(g: Gen, rng: Rng): void {
  // big set pieces first (temples, core) so they get room
  const order = [...g.plan.nodes].sort((a, b) => prio(b) - prio(a) || a.id - b.id);
  for (const n of order) RECIPES[n.kind]?.(g, rng, n);
}
const prio = (n: GNode) => (n.kind === 'core' ? 5 : n.kind === 'temple' ? 4 : n.kind === 'colonnade' ? 3 : n.role === 'start' ? 2 : 1);

// ---- links ------------------------------------------------------------------------------------------------------------
export function dressLinks(g: Gen, rng: Rng): void {
  const { nodes, links } = g.plan;
  for (const l of links) {
    if (l.kind === 'bridge' || l.kind === 'stairs') continue;
    const A = nodes[l.a], B = nodes[l.b], L = l.len, ux = (B.x - A.x) / L, uz = (B.z - A.z) / L, px = -uz, pz = ux;
    const t0 = A.radius / L, t1 = 1 - B.radius / L;
    if (t1 - t0 < 0.15) continue;
    const k = Math.floor(((t1 - t0) * L) / 14);
    for (let i = 0; i < k; i++) {
      if (!rng.chance(0.5)) continue;
      const t = t0 + ((i + 0.5) / k) * (t1 - t0), sgn = rng.chance(0.5) ? 1 : -1, off = l.width / 2 + rng.range(1, 3);
      const x = A.x + ux * t * L + px * off * sgn, z = A.z + uz * t * L + pz * off * sgn;
      const kind = l.kind === 'causeway' ? BOULDERS : rng.chance(0.6) ? BROKEN : ['Rubble_A', 'Rubble_B', 'Boulder_C'];
      P(g, rng, pickAvail(rng, kind), x, z, rng.range(0, TAU), rng.range(0.85, 1.15), A.id, { tol: 1.0, sink: 0.1 });
    }
    // pillar pairs flanking long processional ways
    if (g.plan.params.pillarDensity > 0.7 && (t1 - t0) * L > 24 && l.kind !== 'causeway' && rng.chance(0.45)) {
      const t = (t0 + t1) / 2, off = l.width / 2 + 1.5;
      for (const sgn of [-1, 1]) {
        const x = A.x + ux * t * L + px * off * sgn, z = A.z + uz * t * L + pz * off * sgn;
        const sSide = dcos(yawTo(px * sgn, pz * sgn)) > 0.42;
        P(g, rng, pickAvail(rng, sSide ? LOWBROKEN : ['Pillar_A', 'Pillar_B', 'PillarBroken_C']), x, z, rng.range(0, TAU), 1, A.id, { tol: 0.8 });
      }
    }
  }
}

// ---- filler (non-floor land) ----------------------------------------------------------------------------------------------
export function dressFiller(g: Gen, rng: Rng): void {
  const P0 = g.plan.params, { n, half, walk, floorDist, ridge, region } = g;
  const cand: number[] = [];
  for (let i = 0; i < n * n; i++) if (walk[i] !== Walk.Void && floorDist[i] > 2.5 && floorDist[i] < 40) cand.push(i);
  const total = Math.min(420, Math.round(cand.length / 70));
  for (let k = 0; k < total; k++) {
    const i = cand[rng.int(0, cand.length - 1)], x = (i % n) + rng.range(0, 1) - half, z = Math.floor(i / n) + rng.range(0, 1) - half;
    const nid = region[i];
    if (ridge[i] > 1 || walk[i] === Walk.Blocked) {
      if (!rng.chance(0.55 * P0.rockDensity)) continue;
      const name = rng.chance(0.4) ? pickAvail(rng, ['CliffChunk_A', 'CliffChunk_B', 'CliffChunk_D']) : pickAvail(rng, ['Boulder_A', 'Boulder_C']);
      place(g, rng, name!, x, z, rng.range(0, TAU), rng.range(1.0, 1.9), { nodeId: nid, ground: 'land', tol: 6, sink: 0.6, noColliders: true });
      continue;
    }
    const w = { rock: P0.rockDensity, ruin: P0.wallDensity + P0.pillarDensity * 0.5, crystal: P0.crystalDensity * 1.2 };
    const pick = rng.weighted(['rock', 'ruin', 'crystal'] as const, (k2) => w[k2]);
    if (pick === 'rock') place(g, rng, pickAvail(rng, rng.chance(0.3) ? RUBBLE : BOULDERS)!, x, z, rng.range(0, TAU), rng.range(0.8, 1.6), { nodeId: nid, tol: 1.4, sink: 0.2 });
    else if (pick === 'crystal') {
      if (rng.chance(0.35) && g.plan.nodes[nid]) crystalCluster(g, rng, { ...g.plan.nodes[nid], x: x - 0, z } as GNode, x, z, rng.chance(0.4));
      else place(g, rng, pickAvail(rng, rng.chance(0.6) ? CRYS_S : CRYS_M)!, x, z, rng.range(0, TAU), rng.range(0.8, 1.2), { nodeId: nid, tol: 1, sink: 0.1 });
    } else {
      const r = rng.next();
      const name = r < 0.35 ? pickAvail(rng, ['Wall_A', 'Wall_A', 'Wall_B']) : r < 0.65 ? pickAvail(rng, BROKEN) : r < 0.8 ? pickAvail(rng, ['PillarFallen_A', 'PillarFallen_B']) : pickAvail(rng, SLABS);
      place(g, rng, name!, x, z, rng.range(0, TAU), rng.range(0.85, 1.1), { nodeId: nid, tol: 0.8 });
    }
  }
}

// ---- edges: cliffs, roots, undersides, debris, distant isles ----------------------------------------------------------------
export function dressEdges(g: Gen, rng: Rng): void {
  const { n, half, keep } = g, P0 = g.plan.params;
  const rift = g.pois.find(p => p.arena?.kind === 'rift');
  const cliffP = 0.5 + P0.rockDensity * 0.15;
  for (let vz = 6; vz < n - 6; vz += 5) for (let vx = 6; vx < n - 6; vx += 5) {
    const x = vx + rng.range(-2, 2) - half, z = vz + rng.range(-2, 2) - half, l = landAt(g, x, z);
    if (l <= -0.6 || l >= 2.2) continue;
    // 절벽 봉인의 낙사 지점을 커다란 해안 장식으로 가리지 않는다.
    if (rift && (x - rift.x) ** 2 + (z - rift.z) ** 2 < 16 ** 2) continue;
    const ci = Math.floor(z + half) * n + Math.floor(x + half);
    let nearDeck = false;
    for (let dz = -3; dz <= 3 && !nearDeck; dz++) for (let dx = -3; dx <= 3; dx++) { const j = ci + dz * n + dx; if (j >= 0 && j < n * n && keep[j] === 3) { nearDeck = true; break; } }
    if (nearDeck) continue;
    const gx = landAt(g, x + 1, z) - landAt(g, x - 1, z), gz = landAt(g, x, z + 1) - landAt(g, x, z - 1);
    const gl = len(gx, gz) || 1, ox = -gx / gl, oz = -gz / gl, out = yawTo(ox, oz);
    const h = landHeight(g, x - ox * 1.5, z - oz * 1.5);
    const r = rng.next();
    if (r < cliffP) {
      place(g, rng, pickAvail(rng, ['CliffChunk_A', 'CliffChunk_B', 'CliffChunk_C', 'CliffChunk_D', 'CliffChunk_E'])!, x + ox * 1.3, z + oz * 1.3, out + rng.range(-0.4, 0.4), rng.range(0.8, 1.35),
        { y: h - rng.range(0.3, 1.5), ground: 'any', overlap: true, occupy: 0, noColliders: true });
    } else if (r < cliffP + 0.12) {
      place(g, rng, 'Roots_A', x - ox * 0.4, z - oz * 0.4, out, rng.range(0.8, 1.2), { y: h + 0.05, ground: 'any', overlap: true, occupy: 0, noColliders: true });
    } else if (r < cliffP + 0.3) {
      place(g, rng, pickAvail(rng, BOULDERS)!, x - ox * 2.5, z - oz * 2.5, rng.range(0, TAU), rng.range(0.8, 1.6), { ground: 'land', tol: 1.6, sink: 0.25, noColliders: rng.chance(0.5) });
    }
  }
  // island undersides: principal axes of each island's cells
  const isl = g.plan.islands;
  const acc = Array.from({ length: isl }, () => ({ n: 0, sx: 0, sz: 0, sxx: 0, szz: 0, sxz: 0, hmin: 1e9 }));
  for (let i = 0; i < n * n; i++) {
    if (g.walk[i] === Walk.Void || g.region[i] < 0) continue;
    const I = g.plan.nodes[g.region[i]].island, a = acc[I], x = (i % n) + 0.5 - half, z = Math.floor(i / n) + 0.5 - half;
    a.n++; a.sx += x; a.sz += z; a.sxx += x * x; a.szz += z * z; a.sxz += x * z;
    const v = Math.floor(i / n) * g.s + (i % n); if (g.height[v] < a.hmin) a.hmin = g.height[v];
  }
  for (const a of acc) {
    if (a.n < 30) continue;
    const mx = a.sx / a.n, mz = a.sz / a.n, cxx = a.sxx / a.n - mx * mx, czz = a.szz / a.n - mz * mz, cxz = a.sxz / a.n - mx * mz;
    const tr = (cxx + czz) / 2, det = Math.sqrt(Math.max(0, ((cxx - czz) / 2) * ((cxx - czz) / 2) + cxz * cxz));
    const l1 = tr + det, l2 = Math.max(1, tr - det);
    let ex = cxz, ez = l1 - cxx; if (Math.abs(ex) + Math.abs(ez) < 1e-6) { ex = 1; ez = 0; }
    const el = len(ex, ez); ex /= el; ez /= el;
    const major = Math.sqrt(l1) * 2, minor = Math.sqrt(l2) * 2;     // ≈ radius-ish extents
    const pieces = clamp(Math.round(major / (minor * 1.25)), 1, 4);
    for (let k = 0; k < pieces; k++) {
      const t = pieces === 1 ? 0 : (k / (pieces - 1) - 0.5) * major * 1.1;
      const sc = clamp((minor * 2.1) / 36, 0.35, 3.2) * rng.range(0.9, 1.1);
      place(g, rng, pickAvail(rng, ['IslandUnder_A', 'IslandUnder_B', 'IslandUnder_C'])!, mx + ex * t, mz + ez * t, rng.range(0, TAU), sc,
        { y: a.hmin - 2.2 - sc * 1.6, ground: 'any', overlap: true, occupy: 0, noColliders: true });
    }
  }
  // floating debris in the void
  const o = g.plan.outline, fr = rng.int(42, 60);
  for (let k = 0, t = 0; k < fr && t < fr * 8; t++) {
    const a = rng.range(0, TAU), r = rng.range(40, 178), x = o.cx + dsin(a) * r, z = o.cz + dcos(a) * r;
    if (Math.abs(x) > 185 || Math.abs(z) > 185 || landAt(g, x, z) > -4) continue;
    const big = rng.chance(0.2);
    place(g, rng, pickAvail(rng, big ? ['FloatRock_E', 'FloatRock_C'] : ['FloatRock_A', 'FloatRock_B', 'FloatRock_C', 'FloatRock_D'])!, x, z, rng.range(0, TAU), rng.range(big ? 1.5 : 0.8, big ? 3.4 : 2.2),
      { y: rng.range(-16, 14), ground: 'void', overlap: true, occupy: 0, noColliders: true });
    k++;
  }
  // distant isles ring (background)
  const di = rng.int(6, 8), a0 = rng.range(0, TAU);
  for (let k = 0; k < di; k++) {
    const a = a0 + (k / di) * TAU + rng.range(-0.25, 0.25), r = rng.range(320, 560);
    place(g, rng, pickAvail(rng, ['DistantIsle_A', 'DistantIsle_B', 'DistantIsle_C'])!, dsin(a) * r, dcos(a) * r, rng.range(0, TAU), rng.range(1.1, 2.6),
      { y: rng.range(-40, 70), ground: 'any', overlap: true, occupy: 0, noColliders: true });
  }
}

export { keepDisc };
