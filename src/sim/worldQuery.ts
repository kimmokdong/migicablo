// [W1] Static world collision and height queries.
import type { Rng } from '../core/rng';
import { Walk, cellIndex, heightAt, walkAt } from '../world/types';
import type { Collider, WorldData } from '../world/types';
import type { SimCtx, Vec2 } from './ctx';

interface ColliderShape { c: Collider; cos: number; sin: number; hx: number; hz: number }
const shapesByWorld = new WeakMap<WorldData, ColliderShape[]>();

function colliderShapes(world: WorldData): ColliderShape[] {
  let shapes = shapesByWorld.get(world);
  if (shapes?.length === world.colliders.length) return shapes;
  shapes = world.colliders.map(c => {
    if (c.t === 'circle') return { c, cos: 1, sin: 0, hx: c.r, hz: c.r };
    const cos = Math.cos(c.rot), sin = Math.sin(c.rot);
    return {
      c, cos, sin,
      hx: Math.abs(cos) * c.hx + Math.abs(sin) * c.hz,
      hz: Math.abs(sin) * c.hx + Math.abs(cos) * c.hz,
    };
  });
  shapesByWorld.set(world, shapes);
  return shapes;
}

function overlapsCollider(world: WorldData, x: number, z: number, halfCell: number, tallOnly: boolean): boolean {
  const shapes = colliderShapes(world);
  for (let i = 0; i < shapes.length; i++) {
    const { c, hx, hz, cos, sin } = shapes[i];
    if (tallOnly && c.h <= 3) continue;
    const dx = x - c.x, dz = z - c.z;
    if (Math.abs(dx) >= hx + halfCell || Math.abs(dz) >= hz + halfCell) continue;
    if (c.t === 'circle') {
      const ex = Math.max(0, Math.abs(dx) - halfCell), ez = Math.max(0, Math.abs(dz) - halfCell);
      if (ex * ex + ez * ez < c.r * c.r) return true;
    } else {
      const margin = halfCell * (Math.abs(cos) + Math.abs(sin));
      if (Math.abs(dx * cos - dz * sin) < c.hx + margin &&
          Math.abs(dx * sin + dz * cos) < c.hz + margin) return true;
    }
  }
  return false;
}

/** True when a world cell's square intersects a static collider. */
export function cellHasCollider(world: WorldData, x: number, z: number): boolean {
  return overlapsCollider(world, x, z, world.cell / 2, false);
}

/** Floating actors may hover over Void and low obstacles, within the world bounds. */
export function isWalkable(ctx: SimCtx, x: number, z: number, floating: boolean): boolean {
  const i = cellIndex(ctx.world, x, z);
  return i >= 0 && (floating || ctx.world.walk[i] === Walk.Open) &&
    !overlapsCollider(ctx.world, x, z, 0, floating);
}

export function isVoid(ctx: SimCtx, x: number, z: number): boolean {
  return walkAt(ctx.world, x, z) === Walk.Void;
}

export function groundY(ctx: SimCtx, x: number, z: number): number {
  return heightAt(ctx.world, x, z);
}

function pushBox(out: Vec2, x: number, z: number, r: number, hx: number, hz: number, cos: number, sin: number): boolean {
  const dx = out.x - x, dz = out.z - z;
  const lx = dx * cos - dz * sin, lz = dx * sin + dz * cos;
  if (Math.abs(lx) >= hx + r || Math.abs(lz) >= hz + r) return false;
  let px = lx - Math.max(-hx, Math.min(hx, lx)), pz = lz - Math.max(-hz, Math.min(hz, lz));
  const d2 = px * px + pz * pz;
  if (d2 >= r * r) return false;
  if (d2 > 0) {
    const scale = r / Math.sqrt(d2) - 1;
    px *= scale;
    pz *= scale;
  } else if (hx - Math.abs(lx) <= hz - Math.abs(lz)) {
    px = (lx < 0 ? -1 : 1) * (hx + r - Math.abs(lx));
  } else {
    pz = (lz < 0 ? -1 : 1) * (hz + r - Math.abs(lz));
  }
  out.x += px * cos + pz * sin;
  out.z += -px * sin + pz * cos;
  return true;
}

/** Push a circle out of nearby solid cells and colliders. Returns whether the position changed. */
export function resolveCircle(ctx: SimCtx, x: number, z: number, r: number, floating: boolean, allowVoid: boolean, out: Vec2): boolean {
  const world = ctx.world, cells = world.cells, cell = world.cell, halfCell = cell / 2;
  const half = cells * halfCell, bound = Math.max(0, half - Math.max(r, 1e-5));
  const shapes = colliderShapes(world);
  out.x = Math.max(-bound, Math.min(bound, x));
  out.z = Math.max(-bound, Math.min(bound, z));
  for (let pass = 0; pass < 4; pass++) {
    const startX = out.x, startZ = out.z;
    if (!floating) {
      const minX = Math.max(0, Math.floor((out.x + half - r) / cell));
      const maxX = Math.min(cells - 1, Math.floor((out.x + half + r) / cell));
      const minZ = Math.max(0, Math.floor((out.z + half - r) / cell));
      const maxZ = Math.min(cells - 1, Math.floor((out.z + half + r) / cell));
      for (let iz = minZ; iz <= maxZ; iz++) {
        for (let ix = minX; ix <= maxX; ix++) {
          const walk = world.walk[iz * cells + ix];
          if (walk === Walk.Blocked || (!allowVoid && walk === Walk.Void)) {
            pushBox(out, ix * cell + halfCell - half, iz * cell + halfCell - half, r, halfCell, halfCell, 1, 0);
          }
        }
      }
    }
    for (let i = 0; i < shapes.length; i++) {
      const { c, hx, hz, cos, sin } = shapes[i];
      if (floating && c.h <= 3) continue;
      const dx = out.x - c.x, dz = out.z - c.z;
      if (Math.abs(dx) >= hx + r || Math.abs(dz) >= hz + r) continue;
      if (c.t === 'box') {
        pushBox(out, c.x, c.z, r, c.hx, c.hz, cos, sin);
      } else {
        const reach = c.r + r, d2 = dx * dx + dz * dz;
        if (d2 < reach * reach) {
          if (d2 === 0) out.x += reach;
          else {
            const scale = reach / Math.sqrt(d2) - 1;
            out.x += dx * scale;
            out.z += dz * scale;
          }
        }
      }
    }
    out.x = Math.max(-bound, Math.min(bound, out.x));
    out.z = Math.max(-bound, Math.min(bound, out.z));
    if (Math.abs(out.x - startX) + Math.abs(out.z - startZ) < 1e-8) break;
  }
  return Math.abs(out.x - x) + Math.abs(out.z - z) >= 1e-8;
}

/** Subdivide fast motion to keep circles from tunnelling through cells or thin colliders. */
export function moveCircle(ctx: SimCtx, x: number, z: number, dx: number, dz: number, r: number,
  floating: boolean, allowVoid: boolean, stopOnCollision: boolean, out: Vec2): boolean {
  const n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dz)) / Math.min(0.3, ctx.world.cell / 3)));
  const sx = dx / n, sz = dz / n;
  let blocked = false;
  for (let i = 0; i < n; i++) {
    const hit = resolveCircle(ctx, x + sx, z + sz, r, floating, allowVoid, out);
    if (hit) {
      blocked = true;
      const walk = walkAt(ctx.world, out.x, out.z);
      if ((!floating && (walk === Walk.Blocked || (walk === Walk.Void && !allowVoid))) ||
          overlapsCollider(ctx.world, out.x, out.z, 0, floating)) {
        out.x = x;
        out.z = z;
      }
      if (stopOnCollision) break;
    }
    x = out.x;
    z = out.z;
  }
  return blocked;
}

export function randomWalkableNear(ctx: SimCtx, rng: Rng, x: number, z: number, rMin: number, rMax: number, floating: boolean, out: Vec2): boolean {
  for (let i = 0; i < 24; i++) {
    const angle = rng.range(0, 2 * Math.PI);
    const r = Math.sqrt(rng.range(rMin * rMin, rMax * rMax));
    const px = x + Math.cos(angle) * r, pz = z + Math.sin(angle) * r;
    if (!isWalkable(ctx, px, pz, floating)) continue;
    out.x = px;
    out.z = pz;
    return true;
  }
  return false;
}

function blocksSight(world: WorldData, x: number, z: number): boolean {
  return x < 0 || z < 0 || x >= world.cells || z >= world.cells || world.walk[z * world.cells + x] === Walk.Blocked;
}

/** Traverse every crossed grid cell and test tall colliders against the segment. */
export function lineOfSight(ctx: SimCtx, x0: number, z0: number, x1: number, z1: number): boolean {
  const world = ctx.world, cell = world.cell, half = world.cells * cell / 2;
  let x = Math.floor((x0 + half) / cell), z = Math.floor((z0 + half) / cell);
  const endX = Math.floor((x1 + half) / cell), endZ = Math.floor((z1 + half) / cell);
  const dx = x1 - x0, dz = z1 - z0, sx = Math.sign(dx), sz = Math.sign(dz);
  const txStep = sx ? cell / Math.abs(dx) : Infinity, tzStep = sz ? cell / Math.abs(dz) : Infinity;
  let tx = sx ? ((x + (sx > 0 ? 1 : 0)) * cell - half - x0) / dx : Infinity;
  let tz = sz ? ((z + (sz > 0 ? 1 : 0)) * cell - half - z0) / dz : Infinity;
  while (!blocksSight(world, x, z)) {
    if (x === endX && z === endZ) break;
    if (x === endX) { z += sz; continue; }
    if (z === endZ) { x += sx; continue; }
    if (Math.abs(tx - tz) < 1e-9) {
      if (blocksSight(world, x + sx, z) || blocksSight(world, x, z + sz)) return false;
      x += sx;
      z += sz;
      tx += txStep;
      tz += tzStep;
    } else if (tx < tz) {
      x += sx;
      tx += txStep;
    } else {
      z += sz;
      tz += tzStep;
    }
  }
  if (blocksSight(world, x, z)) return false;

  const len2 = dx * dx + dz * dz, shapes = colliderShapes(world);
  for (let i = 0; i < shapes.length; i++) {
    const { c, hx, hz, cos, sin } = shapes[i];
    if (c.h <= 3 || c.x + hx < Math.min(x0, x1) || c.x - hx > Math.max(x0, x1) ||
        c.z + hz < Math.min(z0, z1) || c.z - hz > Math.max(z0, z1)) continue;
    const ex = x0 - c.x, ez = z0 - c.z;
    if (c.t === 'circle') {
      const t = len2 ? Math.max(0, Math.min(1, -(dx * ex + dz * ez) / len2)) : 0;
      const px = ex + t * dx, pz = ez + t * dz;
      if (px * px + pz * pz <= c.r * c.r) return false;
    } else {
      const lx = ex * cos - ez * sin, lz = ex * sin + ez * cos;
      const vx = dx * cos - dz * sin, vz = dx * sin + dz * cos;
      if ((!vx && Math.abs(lx) > c.hx) || (!vz && Math.abs(lz) > c.hz)) continue;
      const ax = vx ? (-c.hx - lx) / vx : -Infinity, bx = vx ? (c.hx - lx) / vx : Infinity;
      const az = vz ? (-c.hz - lz) / vz : -Infinity, bz = vz ? (c.hz - lz) / vz : Infinity;
      if (Math.max(0, Math.min(ax, bx), Math.min(az, bz)) <= Math.min(1, Math.max(ax, bx), Math.max(az, bz))) return false;
    }
  }
  return true;
}
