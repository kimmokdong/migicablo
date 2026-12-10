// env_waterfall — 512×1024 seamless vertical streaks (R) + foam (G); scroll along v in the shader.
import { fbm, pnoise, worley, W, clamp, smoothstep } from '../lib/noise.mjs';
import { evalChannels, writePacked } from '../lib/maps.mjs';

export default function envWaterfall(ctx) {
  const w = 512, h = 1024;
  // aspect 1:2 → use double frequency along v to keep features isotropic in pixels
  const ch = evalChannels(w, h, (u, v, o) => {
    const wu = u + 0.02 * fbm(u, v, 2, 3, 1, 0.5, 4);
    const streak = 0.5 + 0.5 * fbm(wu, v, 16, 4, 2, 0.5, 2);
    const fine = 0.5 + 0.5 * pnoise(wu, v, 64, 3, 4);
    o[0] = Math.pow(clamp(streak * 0.75 + fine * 0.35), 2);
    worley(u + 0.02 * pnoise(u, v, 8, 4, 16), v, 12, 24, 5);
    const bub = 1 - Math.min(1, W.f1);
    const foamMask = smoothstep(0.0, 0.5, fbm(u, v, 4, 4, 6, 0.5, 8));
    o[1] = clamp(Math.pow(bub, 2.2) * (0.4 + 0.8 * foamMask) + 0.3 * smoothstep(0.1, 0.6, fbm(u, v, 8, 4, 7, 0.5, 16)));
  }, 2);
  return writePacked(ctx, 'env_waterfall', w, h, ch, { norm: [true, true] });
}
