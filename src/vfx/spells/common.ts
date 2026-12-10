// Shared helpers for spell visuals: element colours in linear HDR-ready form, small math utils.
import * as THREE from 'three';
import { ELEMENTS, type ElementId } from '../../data/elements';

const _c = new THREE.Color();
/** Linear RGB of an element colour field ('core' | 'secondary' | 'dark') scaled by `k` (HDR). Writes into `out`. */
export function elColor(el: ElementId, field: 'core' | 'secondary' | 'dark', k: number, out: [number, number, number]): [number, number, number] {
  _c.setHex(ELEMENTS[el][field]); // setHex converts sRGB → linear working space
  out[0] = _c.r * k; out[1] = _c.g * k; out[2] = _c.b * k; return out;
}
/** Constant linear colour from an sRGB hex (call at module level only). */
export function lin(hex: number, k = 1): [number, number, number] { _c.setHex(hex); return [_c.r * k, _c.g * k, _c.b * k]; }

export const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const easeOut = (t: number) => 1 - Math.pow(1 - clamp01(t), 3);
export const easeIn = (t: number) => Math.pow(clamp01(t), 2);
export const smooth = (a: number, b: number, x: number) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const TAU = Math.PI * 2;
