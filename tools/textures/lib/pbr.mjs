// Turns generated fields (height in metres, linear albedo, roughness, metallic) into the 4 PBR PNGs + review sheets.
import path from 'node:path';
import { heightToNormal, heightToAO, minmax } from './field.mjs';
import { img, enc, u8, save, tile, down, crop, sheet, shade, channel } from './image.mjs';

export function finishSet(ctx, set) {
  const { name, N, tileM, height, albedo, rough } = set;
  const metal = set.metal || null;
  const texel = tileM / N;
  const nrm = heightToNormal(height, N, N, texel, set.normalStrength ?? 1);
  let ao = heightToAO(height, N, N, texel, set.aoStrength ?? 1, set.aoRadii);
  if (set.aoExtra) for (let i = 0; i < ao.length; i++) ao[i] *= set.aoExtra[i];

  const albAO = set.albedoAO ?? 0.25;
  const alb = img(N, N, 3), nrmI = img(N, N, 3), orm = img(N, N, 3), hgt = img(N, N, 1);
  const albLin = new Float32Array(N * N * 3);
  const [hmn, hmx] = minmax(height);
  const hs = hmx > hmn ? 1 / (hmx - hmn) : 0;
  for (let i = 0; i < N * N; i++) {
    const k = 1 - albAO + albAO * ao[i];
    for (let c = 0; c < 3; c++) {
      const v = albedo[i * 3 + c] * k;
      albLin[i * 3 + c] = v;
      alb.data[i * 3 + c] = enc(v);
      nrmI.data[i * 3 + c] = u8(nrm[i * 3 + c] * 0.5 + 0.5);
    }
    orm.data[i * 3] = u8(ao[i]);
    orm.data[i * 3 + 1] = u8(rough[i]);
    orm.data[i * 3 + 2] = metal ? u8(metal[i]) : 0;
    hgt.data[i] = u8((height[i] - hmn) * hs);
  }
  const out = ctx.outDir;
  const files = {};
  files[`${name}_albedo.png`] = save(path.join(out, `${name}_albedo.png`), alb);
  files[`${name}_normal.png`] = save(path.join(out, `${name}_normal.png`), nrmI);
  files[`${name}_orm.png`] = save(path.join(out, `${name}_orm.png`), orm);
  files[`${name}_height.png`] = save(path.join(out, `${name}_height.png`), hgt);

  // ---- review ----
  const lit = shade(N, albLin, nrm, rough, metal, ao, set.preview || {});
  const litT = tile(lit, 2);
  const farTiles = Math.max(2, Math.round(set.farTiles ?? 6));
  // "gameplay distance" view: ~40 px per metre on a 1600 px wide screen at ~25 m
  const farPx = Math.max(64, Math.round(tileM * 40));
  const farBig = tile(down(lit, Math.max(1, Math.floor(N / farPx))), farTiles);
  const rows = [
    [down(tile(alb, 2), 2), down(litT, 2), farBig.w > 1024 ? crop(farBig, 0, 0, 1024, 1024) : farBig],
    [crop(litT, N - 512, N - 512, 1024, 1024), nrmI, channel(orm, 1)],
  ];
  const reviewFile = path.join(ctx.reviewDir, `${name}_sheet.png`);
  save(reviewFile, sheet(rows));
  return { files, review: reviewFile, meta: { tileMeters: tileM, heightRangeM: [hmn, hmx] } };
}
