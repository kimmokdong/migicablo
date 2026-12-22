// Shared VFX textures + uniforms. Every VFX material references the SAME uniform objects (VU) so one write per frame
// updates all of them. Missing files fall back to procedural canvases generated at runtime (never blocks).
import * as THREE from 'three';
import { assetUrl } from '../../core/assetUrl';
import { ELEMENTS, ELEMENT_IDS, type ElementId } from '../../data/elements';

/** Sprite names in vfx_particles.webp (8×8 atlas, index = position in this list; matches vfx_particles.json). */
export const SPRITE_NAMES = [
  'glow_soft', 'glow_tight', 'spark_core', 'star_4pt', 'streak', 'ring', 'smoke_1', 'smoke_2',
  'smoke_3', 'smoke_4', 'smoke_5', 'smoke_6', 'flame_1', 'flame_2', 'flame_3', 'flame_4',
  'flame_5', 'flame_6', 'ember', 'water_droplet', 'splash_crown_1', 'splash_crown_2', 'ice_shard_1', 'ice_shard_2',
  'ice_shard_3', 'snowflake_1', 'snowflake_2', 'leaf_petal', 'rock_chunk_1', 'rock_chunk_2', 'rock_chunk_3', 'rock_chunk_4',
  'lightning_flare', 'lens_ghost', 'rune_1', 'rune_2', 'rune_3', 'rune_4', 'rune_5', 'rune_6',
  'rune_7', 'rune_8', 'bubble', 'poison_blob_1', 'poison_blob_2', 'dust_mote', 'crescent_slash_1', 'crescent_slash_2',
  'wind_streak_1', 'wind_streak_2', 'wind_streak_3', 'hex_prism', 'shockwave_thin', 'shockwave_thick', 'magic_sparkle_1', 'magic_sparkle_2',
  'glow_ring_soft', 'star_6pt', 'orb_halo', 'flare_cross', 'smoke_wisp', 'circle_solid', 'noise_blob', 'trail_taper',
] as const;
export type SpriteName = (typeof SPRITE_NAMES)[number];
/** SPR.flame_1 → atlas cell index. */
export const SPR = Object.fromEntries(SPRITE_NAMES.map((n, i) => [n, i])) as Record<SpriteName, number>;
/** Sprite groups for random variation (pass as `sprite: SPRG.smoke`). */
export const SPRG = {
  smoke: [6, 7, 8, 9, 10, 11], flame: [12, 13, 14, 15, 16, 17], rock: [28, 29, 30, 31], ice: [22, 23, 24],
  snow: [25, 26], rune: [34, 35, 36, 37, 38, 39, 40, 41], sparkle: [54, 55], wind: [48, 49, 50], poison: [43, 44],
  splash: [20, 21], crescent: [46, 47],
};

/** Colour-ramp rows in vfx_ramps.webp: element index 0..9, then extras. Ramps run dark (u=0) → white-hot (u=1). */
export const RAMP = {
  fire: 0, water: 1, ice: 2, lightning: 3, poison: 4, wind: 5, earth: 6, light: 7, dark: 8, gravity: 9,
  hellfire: 10, stormfrost: 11, magma: 12, void: 13, venomTide: 14, neutral: 15,
} as const;
export const RAMP_ROWS = 16;
export function rampOf(el: ElementId): number { return ELEMENTS[el].index; }
/** v coordinate (texture space, flipY) of the centre of a ramp row. */
export function rampV(row: number): number { return 1 - (row * 4 + 2) / 64; }

// ---------------------------------------------------------------------------------------------------------------
const loader = new THREE.TextureLoader();
export const vfxTexturesPending: Promise<void>[] = [];

function load(file: string, fallback: HTMLCanvasElement, srgb: boolean, repeat: boolean, mips = true): THREE.Texture {
  const t = new THREE.Texture(fallback as unknown as HTMLImageElement);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.generateMipmaps = mips; t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter; t.anisotropy = 4;
  t.needsUpdate = true;
  vfxTexturesPending.push(new Promise<void>((res) => {
    loader.load(assetUrl(`textures/${file}`), (img) => { t.image = img.image; t.needsUpdate = true; res(); }, undefined,
      () => { console.warn('[vfx] missing texture, using procedural fallback:', file); res(); });
  }));
  return t;
}

// ---- procedural fallbacks ----------------------------------------------------------------------------------------
function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')!];
}
function hash2(x: number, y: number, s: number): number {
  let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x: number, y: number, period: number, s: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const p = (a: number) => ((a % period) + period) % period;
  const a = hash2(p(ix), p(iy), s), b = hash2(p(ix + 1), p(iy), s), c = hash2(p(ix), p(iy + 1), s), d = hash2(p(ix + 1), p(iy + 1), s);
  return (a * (1 - ux) + b * ux) * (1 - uy) + (c * (1 - ux) + d * ux) * uy;
}
function fbm(x: number, y: number, period: number, s: number, oct = 4): number {
  let v = 0, a = 0.5, f = 1, n = 0;
  for (let i = 0; i < oct; i++) { v += a * vnoise(x * f, y * f, period * f, s + i); n += a; a *= 0.5; f *= 2; }
  return v / n;
}
function noiseFallback(kind: 1 | 2): HTMLCanvasElement {
  const N = 128, [c, g] = canvas(N, N), img = g.createImageData(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = (x / N) * 8, v = (y / N) * 8, i = (y * N + x) * 4;
    const f = fbm(u, v, 8, 1), w = fbm(u * 2, v * 2, 16, 7, 2), r = 1 - Math.abs(fbm(u, v, 8, 3) * 2 - 1);
    if (kind === 1) { img.data[i] = f * 255; img.data[i + 1] = w * 255; img.data[i + 2] = r * r * 255; img.data[i + 3] = vnoise(u / 2, v / 2, 4, 9) * 255; }
    else { img.data[i] = fbm(u * 0.25, v * 3, 2, 11) * 255; img.data[i + 1] = fbm(u + f, v + w, 8, 13) * 255; img.data[i + 2] = Math.pow(r, 8) * 255; img.data[i + 3] = Math.pow(1 - Math.abs(w * 2 - 1), 4) * 255; }
  }
  g.putImageData(img, 0, 0); return c;
}
function particlesFallback(): HTMLCanvasElement {
  const N = 512, cell = N / 8, [c, g] = canvas(N, N);
  for (let i = 0; i < 64; i++) {
    const cx = (i % 8) * cell + cell / 2, cy = Math.floor(i / 8) * cell + cell / 2;
    const gr = g.createRadialGradient(cx, cy, 0, cx, cy, cell * 0.45);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(cx - cell / 2, cy - cell / 2, cell, cell);
  }
  return c;
}
function rampsFallback(): HTMLCanvasElement {
  const [c, g] = canvas(256, 64);
  const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');
  const rows: Array<[number, number, number]> = ELEMENT_IDS.map((id) => [ELEMENTS[id].dark, ELEMENTS[id].secondary, ELEMENTS[id].core]);
  rows.push([0x3a0505, 0xff4a10, 0xffd070], [0x101850, 0x7c6cff, 0xd8f6ff], [0x200800, 0xd03a08, 0xffb040], [0x05020c, 0x6a2a9a, 0xff7ae0], [0x082418, 0x3aa070, 0xb8f05a], [0x000000, 0x808080, 0xffffff]);
  rows.forEach((r, i) => {
    const gr = g.createLinearGradient(0, 0, 256, 0);
    gr.addColorStop(0, '#000000'); gr.addColorStop(0.3, hex(r[0])); gr.addColorStop(0.65, hex(r[1])); gr.addColorStop(0.9, hex(r[2])); gr.addColorStop(1, '#ffffff');
    g.fillStyle = gr; g.fillRect(0, i * 4, 256, 4);
  });
  return c;
}
function sigilsFallback(): HTMLCanvasElement {
  const N = 512, [c, g] = canvas(N, N);
  g.strokeStyle = 'rgba(255,255,255,1)'; g.lineWidth = 3;
  for (let q = 0; q < 4; q++) {
    const cx = (q % 2) * 256 + 128, cy = Math.floor(q / 2) * 256 + 128;
    for (const r of [118, 104, 60]) { g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke(); }
    const k = 5 + q; g.beginPath();
    for (let i = 0; i <= k; i++) { const a = (i * 2 * Math.PI * 2) / k; const x = cx + Math.cos(a) * 104, y = cy + Math.sin(a) * 104; i ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.stroke();
  }
  return c;
}

/** Shared VFX uniforms: bind these objects directly into ShaderMaterial.uniforms. */
export const VU = {
  uVfxTime: { value: 0 },
  tNoise: { value: null as unknown as THREE.Texture },
  tNoise2: { value: null as unknown as THREE.Texture },
  tParticles: { value: null as unknown as THREE.Texture },
  tSigils: { value: null as unknown as THREE.Texture },
  tRamps: { value: null as unknown as THREE.Texture },
};
let inited = false;
export function initVfxTextures(): void {
  if (inited) return; inited = true;
  VU.tNoise.value = load('vfx_noise.webp', noiseFallback(1), false, true);
  VU.tNoise2.value = load('vfx_noise2.webp', noiseFallback(2), false, true);
  VU.tParticles.value = load('vfx_particles.webp', particlesFallback(), false, false);
  VU.tSigils.value = load('vfx_sigils.webp', sigilsFallback(), false, false);
  const ramps = load('vfx_ramps.webp', rampsFallback(), true, false, false);
  VU.tRamps.value = ramps;
}
