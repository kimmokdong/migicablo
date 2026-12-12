// Spell balance report (2026-12-12): one offline, single-file, interactive Korean HTML page for all 65 spells.
//   npx tsx tools/sim/buildBalanceReport.ts [--in tools/sim/out/balance] [--out docs/balance/spell-balance.html] [--boss-cache <file>]
// Reads the MEASURED harness output (tools/sim/spellTable.ts: p*.json = per-spell measurements, builds.json = fusion
// parent pairs) and never re-measures; the verdict V, its parts, group medians, flags and power-spike ratios come from
// spellTable.ts's own exported logic (norms / vOf / verdicts / medOf / unreliable / TARGETS). Single-target (boss)
// numbers come from tools/sim/bossDummy.ts (fast: ~20 s of sim per case), the card rows (per-cast damage, cooldown,
// mana) from the sim's spellStats, the reference dps from src/data/spells/dpsRef.ts. The page embeds the data as JSON
// and draws every chart with its own inline SVG code (no dependencies, no network).
import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { SPELLS, CAST_PROFILES, EVOLUTIONS, FUSIONS, BASE_SPELL_BY_ELEMENT } from '../../src/data/spells';
import { DPS_REF } from '../../src/data/spells/dpsRef';
import { ELEMENTS, ELEMENT_IDS, type ElementId } from '../../src/data/elements';
import { REACTIONS } from '../../src/data/reactions';
import { KO } from '../../src/i18n/ko';
import { createSim } from '../../src/sim/sim';
import { makeArenaWorld } from '../../src/world/testWorld';
import { bossDummy } from './bossDummy';
import { norms, vOf, verdicts, medOf, unreliable, TARGETS, type Meas, type BuildVal, type Cell } from './spellTable';

const arg = (k: string, d: string) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : d; };
const IN = arg('--in', 'tools/sim/out/balance');
const OUT = arg('--out', 'docs/balance/spell-balance.html');
const BOSS_SECONDS = 20;   // same as the last tools/sim/out/spellTable_single.md

// ---- inputs
const files = readdirSync(IN).filter(f => f.endsWith('.json')).sort();
if (!files.length) throw new Error(`no measured JSON in ${IN}`);
const all = files.flatMap(f => JSON.parse(readFileSync(join(IN, f), 'utf8')) as Array<Meas | BuildVal>);
const rows = all.filter((x): x is Meas => 'band' in x);
const builds = all.filter((x): x is BuildVal => 'key' in x);
const dataTime = new Date(Math.max(...files.map(f => statSync(join(IN, f)).mtimeMs)));
const N = norms(rows);
const V = verdicts(rows);

// full precision on purpose: rounding here and again on screen gave double-rounding differences vs spellTable.md
const r2 = (x: number, _d?: number) => (Number.isFinite(x) ? x : null);
const grade = (tier: number) => (tier === 0 ? 'base' : tier === 1 ? 'evo' : 'fus');
const reactionKo = (id: string) => (KO[`reaction.${id}`] ?? id).replace(/!$/, '');
const statusKo = (s: string) => s === 'chill2OrFreeze' ? `${KO['status.chill'] ?? '냉기'} 2중첩 또는 ${KO['status.freeze'] ?? '빙결'}`
  : s === 'poison3' ? `${KO['status.poison'] ?? '중독'} 3중첩` : s === 'groundedPull' ? `${KO['status.pull'] ?? '흡인'}(지면)` : KO[`status.${s}`] ?? s;
const trigKo = (el: string) => (el === 'heavy' ? '강타(대지 등)' : ELEMENTS[el as ElementId]?.nameKo ?? el);
const reactionInfo = (id: string) => { const r = REACTIONS.find(x => x.id === id); return { id, ko: reactionKo(id), how: r ? `${statusKo(r.status)} + ${trigKo(r.element)}` : '' }; };

// the harness writes a few English notes; the page shows Korean only
const NOTE_KO: Record<string, string> = { 'never cast': '시전 안 됨', 'control only': '제어만 함', 'COSTS MANA, NOTHING MEASURABLE': '마나만 쓰고 측정되는 효과 없음', 'NO MANA CHARGED': '마나 소모 없음' };
const PRE_KO: Record<string, string> = { 'Poison stacks / clouds to inhale': '빨아들일 중독 중첩·독구름이 필요', 'Poisoned enemies to jump between': '옮겨 다닐 중독된 적이 필요' };
function whyKo(why: string): string {
  const pre = /^precondition: (.*)$/.exec(why);
  if (pre) return `전제 조건: ${PRE_KO[pre[1]] ?? pre[1]}`;
  const el = /^fire has no reaction with it; (\w+) does$/.exec(why);
  if (el) return `화염과는 반응이 없어 ${ELEMENTS[el[1] as ElementId]?.nameKo ?? el[1]} 원소와 짝지음`;
  return why;
}

// ---- group medians and flags, exactly as report(): band set × cast cell × tier
const bandSet = (band: Meas['band']) => rows.filter(r => r.band === band || (band === 'last' && SPELLS[r.id].maxLevel === 1));
const gMedCache = new Map<string, number>();
function groupMedian(r: Meas): number {
  const band: Meas['band'] = r.band === 'last' || SPELLS[r.id].maxLevel === 1 ? 'last' : r.band;
  const k = `${band}|${r.input}|${r.tier}`;
  let m = gMedCache.get(k);
  if (m === undefined) { m = medOf(bandSet(band).filter(x => x.input === r.input && x.tier === r.tier).map(x => V.get(x)!.V)); gMedCache.set(k, m); }
  return m;
}

// ---- card rows (level table), headless sim
const statSim = createSim({ seed: 'balance-report', characterId: 'emberPilgrim', difficulty: 0, world: makeArenaWorld('balance-report'),
  dev: { noSpawn: true, invincible: true, startSpells: [] } });
function cardRow(id: string, level: number) {
  const st = statSim.spellStats?.(id, level);
  const rowsOf = st?.rows ?? [];
  const pick = (k: string) => rowsOf.find(r => r.key === k);
  const dpcRow = pick('dmgPerCast') ?? pick('dmg') ?? rowsOf.find(r => r.kind === 'damage' && r.key !== 'dpsSustained');
  const cd = pick('cooldown'), mana = pick('manaCost') ?? pick('manaPerSec');
  return { dpc: dpcRow ? dpcRow.base : NaN, dpcKey: dpcRow?.key ?? '', cd: cd ? cd.base : NaN, mana: mana ? mana.base : NaN, manaPerSec: mana?.key === 'manaPerSec' };
}

// ---- boss (single target), as singleTarget() in spellTable.ts: last level, alone and with adds, ratio = best ÷ tier median
const ids = Object.keys(SPELLS).filter(id => CAST_PROFILES[id] && rows.some(r => r.id === id));
// --boss-cache <file>: reuse / store the boss numbers (layout iterations without re-running ~35 s of boss sims)
type BossRow = { dps: number; dpm: number; dpsA: number; dpmA: number; ratio: number };
const BOSS_CACHE = arg('--boss-cache', '');
const boss = new Map<string, BossRow>();
if (BOSS_CACHE && existsSync(BOSS_CACHE)) {
  for (const [id, b] of Object.entries(JSON.parse(readFileSync(BOSS_CACHE, 'utf8')) as Record<string, BossRow>)) boss.set(id, { ...b, ratio: NaN });
  console.log(`boss numbers from ${BOSS_CACHE}`);
} else {
  console.log(`boss dummy: ${ids.length} spells × 2 cases × ${BOSS_SECONDS} s …`);
  const t0 = Date.now();
  for (const id of ids) {
    const a = bossDummy(id, { seconds: BOSS_SECONDS }), b = bossDummy(id, { seconds: BOSS_SECONDS, adds: true });
    boss.set(id, { dps: a.dps, dpm: a.mana > 0 ? a.dmg / a.mana : 0, dpsA: b.dps, dpmA: b.mana > 0 ? b.dmg / b.mana : 0, ratio: NaN });
  }
  console.log(`boss dummy done in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  if (BOSS_CACHE) writeFileSync(BOSS_CACHE, JSON.stringify(Object.fromEntries(boss)));
}
const bossMed: Record<string, number> = {};
for (const g of ['base', 'evo', 'fus']) {
  const v = ids.filter(id => grade(SPELLS[id].tier) === g).map(id => { const b = boss.get(id)!; return Math.max(b.dps, b.dpsA); }).sort((x, y) => x - y);
  bossMed[g] = v.length ? v[Math.floor(v.length / 2)] : 0;
}
for (const id of ids) { const b = boss.get(id)!; b.ratio = Math.max(b.dps, b.dpsA) / Math.max(1, bossMed[grade(SPELLS[id].tier)]); }


// ---- power spikes, as fusionInvestment() in spellTable.ts
const last = (id: string | undefined) => rows.find(r => r.id === id && r.level === SPELLS[r.id].maxLevel);
const evoOf = (b?: string) => EVOLUTIONS.find(x => x.from === b)?.to;
const vLast = (id: string | undefined) => { const r = last(id); return r ? V.get(r)!.V : NaN; };
const fusedMed = medOf(Object.values(FUSIONS).map(f => last(f.result)).filter(Boolean).map(r => V.get(r!)!.V));
const status = (x: number, [lo, hi]: readonly number[]) => (!Number.isFinite(x) ? 'na' : x < lo ? 'low' : x > hi ? 'high' : 'ok');
const buildBar = (b: BuildVal | undefined) => {
  if (!b) return null;
  const v = vOf(b.val, N);
  return { V: r2(v.V), D: r2(v.D), C: r2(v.C), T: r2(v.T), hps: r2(b.val.hps.med), kps: r2(b.val.kps.med), ids: b.spells.map(s => s.id) };
};

// ---- one record per measurement
const cellU = (c: Cell | undefined) => (c ? unreliable(c) : false);
function rec(r: Meas) {
  const v = V.get(r)!, m = groupMedian(r);
  const card = cardRow(r.id, r.level);
  const isLast = r.level === SPELLS[r.id].maxLevel;
  const b = isLast ? boss.get(r.id) : undefined;
  const flag = v.V > m * 1.8 ? '▲' : v.V < m / 1.8 ? '▼' : '';
  return {
    level: r.level, band: r.band,
    V: r2(v.V), D: r2(v.D), C: r2(v.C), T: r2(v.T), Vr: r2(v.Vr), gMed: r2(m), gRatio: r2(v.V / m), flag,
    arenas: v.Vr / v.V > 1.5 || v.Vr / v.V < 1 / 1.5,
    hps: r2(r.val.hps.med), kps: r2(r.val.kps.med), ctrl: r2(r.val.ctrlPs), slow: r2(r.val.slowPs), team: r2(r.val.teamPs.med),
    team2: r.val2 ? r2(r.val2.teamPs.med) : null, partner: r.val2?.partner ?? null, partnerWhy: r.val2 ? whyKo(r.val2.why) : null,
    rx: r2(r.val.rxShare), rxSolo: r2(r.rxSolo), mps: r2(r.val.spentPs), mpsU: r2(r.manaPerSec), hpm: r2(r.hpm.med), kpm: r2(r.kpm.med),
    S: r2(r.hpmS), L: r2(r.hpmL), still: r2(r.hpmStill), eliteHps: r2(r.elitePs), eliteHpm: r2(r.elitePm), ctrlPm: r2(r.ctrlPm), slowPm: r2(r.slowPm),
    prevent: r2(r.val.takenPrevPs), casts: r2(r.casts), manaPerCast: r2(r.manaPerCast),
    rxKinds: Object.fromEntries(Object.entries(r.val.rxKinds ?? {}).map(([k, c]) => [k, r2(c)])),
    u: { hps: cellU(r.val.hps), kps: cellU(r.val.kps), team: cellU(r.val.teamPs), hpm: cellU(r.hpm), team2: cellU(r.val2?.teamPs) },
    dpc: r2(card.dpc, 2), dpcKey: card.dpcKey, cd: r2(card.cd, 3), mana: r2(card.mana, 2), manaPerSec: card.manaPerSec,
    dpsRef: DPS_REF[r.id]?.[r.level - 1] ?? null,
    bossDps: b ? r2(b.dps, 1) : null, bossDpsA: b ? r2(b.dpsA, 1) : null, bossDpm: b ? r2(b.dpm, 2) : null, bossDpmA: b ? r2(b.dpmA, 2) : null,
    bossRatio: b ? r2(b.ratio, 3) : null,
    note: NOTE_KO[r.note] ?? r.note,
  };
}

const spells = ids.map(id => {
  const d = SPELLS[id];
  const g = grade(d.tier);
  const ms = rows.filter(r => r.id === id).sort((a, b) => a.level - b.level);
  const lv = ms.map(rec);
  const first = ms[ms.length - 1];
  const evoFrom = EVOLUTIONS.find(e => e.to === id)?.from ?? null;
  const evolvesTo = evoOf(id) ?? null;
  const baseOfLine = g === 'base' ? id : g === 'evo' ? evoFrom : null;
  const fusionsIn = baseOfLine ? Object.values(FUSIONS).filter(f => BASE_SPELL_BY_ELEMENT[f.a] === baseOfLine || BASE_SPELL_BY_ELEMENT[f.b] === baseOfLine).map(f => f.result) : [];
  let evo = null as null | { base: string; ratio: number | null; vEvo: number | null; vBase: number | null; st: string };
  if (g === 'evo' && evoFrom) {
    const x = vLast(id) / vLast(evoFrom);
    evo = { base: evoFrom, ratio: r2(x), vEvo: r2(vLast(id)), vBase: r2(vLast(evoFrom)), st: status(x, TARGETS.evo) };
  }
  let fus = null as null | Record<string, unknown>;
  const recipe = Object.values(FUSIONS).find(f => f.result === id);
  if (recipe) {
    const ba = BASE_SPELL_BY_ELEMENT[recipe.a]!, bb = BASE_SPELL_BY_ELEMENT[recipe.b]!;
    const ea = evoOf(ba), eb = evoOf(bb);
    const vA = vLast(ea), vB = vLast(eb);
    const vE = Math.max(Number.isFinite(vA) ? vA : 0, Number.isFinite(vB) ? vB : 0);
    const best = ea && eb ? (vA >= vB ? ea : eb) : ea ?? eb ?? null;
    const bp = builds.find(b => b.key === `${id}:basePair`), ep = builds.find(b => b.key === `${id}:evoPair`);
    const vBP = bp ? vOf(bp.val, N).V : NaN, vEP = ep ? vOf(ep.val, N).V : NaN;
    const v = vLast(id);
    const ratio = (x: number, band: readonly number[]) => ({ x: r2(x), st: status(x, band) });
    fus = {
      baseA: ba, baseB: bb, evoA: ea ?? null, evoB: eb ?? null, best, vE: r2(vE), vBP: r2(vBP), vEP: r2(vEP),
      a: ratio(v / vE, TARGETS.single), b: ratio(v / vBP, TARGETS.bp), c: ratio(v / vEP, TARGETS.ep), d: ratio(v / fusedMed, [0.8, 1.3]),
      basePair: buildBar(bp), evoPair: buildBar(ep),
    };
  }
  const bo = boss.get(id)!;
  return {
    id, ko: d.nameKo, grade: g, tier: d.tier, input: first.input, aim: first.aim, elements: d.elements, maxLevel: d.maxLevel,
    evoFrom, evolvesTo, fusionsIn, evo, fus,
    primes: first.primes.map(reactionInfo), detonates: first.detonates.map(reactionInfo),
    weakBoss: bo.ratio < 0.5, lv,
  };
});

const payload = {
  generatedAt: new Date().toISOString(), dataAt: dataTime.toISOString(), files, measurements: rows.length, builds: builds.length,
  norms: { mD: r2(N.mD), mC: r2(N.mC), mT: r2(N.mT), mT2: r2(N.mT2) }, fusedMed: r2(fusedMed),
  bossMed: { base: r2(bossMed.base, 1), evo: r2(bossMed.evo, 1), fus: r2(bossMed.fus, 1) }, bossSeconds: BOSS_SECONDS,
  targets: { evo: TARGETS.evo, a: [TARGETS.single[0], null], b: TARGETS.bp, c: TARGETS.ep, d: [0.8, 1.3] },
  elements: Object.fromEntries(ELEMENT_IDS.map(e => [e, { ko: ELEMENTS[e].nameKo, color: '#' + ELEMENTS[e].core.toString(16).padStart(6, '0') }])),
  spells,
};

function main(): void {
  const json = JSON.stringify(payload).replace(/</g, '\\u003c');
  const html = TEMPLATE.replace('/*__DATA__*/', () => json);
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, html);
  const nLv = spells.reduce((t, s) => t + s.lv.length, 0);
  console.log(`wrote ${OUT}: ${spells.length} spells, ${nLv} level records, ${builds.length} builds, ${(html.length / 1024).toFixed(0)} KB (data ${dataTime.toISOString().slice(0, 16)})`);
}

// TEMPLATE (below) is appended by hand; main() runs at the very end of the file.
const TEMPLATE = String.raw`<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>마법 밸런스 리포트</title>
<style>
:root{--bg:#0b0b0b;--surf:#191919;--surf2:#222;--tx:#efefef;--tx2:#9c9c9c;--grid:#303030;--axis:#474747;--line:rgba(255,255,255,0.10);
--base:#338ced;--evo:#e76624;--fus:#00a888;--ok:#0aac23;--warn:#fbb315;--bad:#dc3c3d}
*{box-sizing:border-box}
html{scroll-behavior:auto}
body{margin:0;background:var(--bg);color:var(--tx);font:14px/1.5 "Malgun Gothic","Apple SD Gothic Neo","Noto Sans KR",system-ui,sans-serif}
button,select,input{font:inherit;color:inherit}
h1{font-size:20px;margin:0}
h2{font-size:16px;margin:0 0 4px}
h3{font-size:14px;margin:12px 0 6px}
.sub{color:var(--tx2);font-size:13px}
.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
header.top{display:flex;align-items:baseline;gap:16px;padding:14px 20px 6px;flex-wrap:wrap}
/* filter bar: one row */
#filters{position:sticky;top:0;z-index:30;background:rgba(11,11,11,0.96);border-bottom:1px solid var(--line);padding:6px 14px;display:flex;align-items:center;gap:6px;flex-wrap:nowrap;overflow-x:auto;scrollbar-width:thin}
.fgroup{display:flex;align-items:center;gap:3px;flex:none}
.sep{width:1px;height:18px;background:rgba(255,255,255,0.16);flex:none}
#filters .chip{padding:1px 7px}
.chip{border:1px solid var(--line);background:var(--surf);border-radius:12px;padding:1px 8px;font-size:13px;cursor:pointer;white-space:nowrap;line-height:20px}
.chip:hover{border-color:#666}
.chip.on{background:#efefef;color:#0b0b0b;border-color:#efefef}
.chip .sw,.el i,.sw{display:inline-block;width:8px;height:8px;border-radius:2px;margin-right:4px;vertical-align:middle}
.chip.on .sw{outline:1px solid #0b0b0b}
#q{width:92px;background:var(--surf);border:1px solid var(--line);border-radius:6px;padding:2px 6px;font-size:13px}
#count{font-variant-numeric:tabular-nums;font-size:13px;white-space:nowrap;flex:none;margin-left:auto;color:var(--tx)}
#count b{font-size:15px}
.btn{border:1px solid var(--line);background:var(--surf);border-radius:6px;padding:2px 10px;cursor:pointer;font-size:13px;white-space:nowrap}
.btn:hover{border-color:#777}
.btn.on{background:#efefef;color:#0b0b0b}
main{padding:10px 20px 80px}
section.card{background:var(--surf);border:1px solid var(--line);border-radius:10px;padding:12px 14px;margin:0 0 14px}
.row2{display:grid;grid-template-columns:1fr 1fr;gap:14px}
@media (max-width:1500px){.row2{grid-template-columns:1fr}}
.toolbar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:2px 0 8px}
.toolbar label{color:var(--tx2);font-size:13px}
select{background:var(--surf2);border:1px solid var(--line);border-radius:6px;padding:1px 4px;font-size:13px}
details.how summary{cursor:pointer;font-weight:600}
details.how ul{margin:6px 0 2px;padding-left:20px}
details.how li{margin:2px 0;color:#d6d6d6}
details.how b{color:var(--tx)}
/* table */
#tblwrap{overflow:auto;max-height:72vh;border:1px solid var(--line);border-radius:6px;background:var(--surf)}
table.main{border-collapse:separate;border-spacing:0;font-size:13px;min-width:100%}
table.main th,table.main td{padding:3px 8px;border-bottom:1px solid var(--line);white-space:nowrap}
table.main thead th{position:sticky;top:0;background:#202020;z-index:3;font-weight:600;color:var(--tx);cursor:pointer;user-select:none;text-align:right;vertical-align:bottom;line-height:1.25}
table.main thead th.txt{text-align:left}
table.main thead th .g{display:block;font-weight:400;color:var(--tx2);font-size:11px}
table.main th.c0,table.main td.c0{position:sticky;left:0;background:var(--surf);z-index:2;text-align:left;border-right:1px solid var(--line)}
table.main thead th.c0{z-index:4;background:#202020}
table.main tbody tr:hover td{background:#232323}
table.main tbody tr.sel td{background:#2b2f36}
table.main tbody tr.sel td.c0{box-shadow:inset 3px 0 0 #efefef}
table.main td.gs,table.main th.gs{border-left:1px solid rgba(255,255,255,0.16)}
.arrow{color:var(--tx);margin-left:2px}
.nm{font-weight:600}
.idt{color:var(--tx2);font-size:11px;margin-left:5px}
.lvb{color:var(--tx2);font-size:11px;margin-left:4px}
.u{color:var(--tx2);margin-left:2px}
.el{display:inline-block;white-space:nowrap;margin-right:6px}
.badge{display:inline-block;border-radius:4px;padding:0 5px;font-size:12px;line-height:18px;white-space:nowrap;border:1px solid}
.badge.ok{color:var(--ok);border-color:var(--ok)}
.badge.warn{color:var(--warn);border-color:var(--warn)}
.badge.bad{color:var(--bad);border-color:var(--bad)}
.flag{color:var(--tx);font-weight:600}
.pin{cursor:pointer;margin:0 6px 0 0;vertical-align:-2px;accent-color:#efefef}
.muted{color:var(--tx2)}
/* charts */
.chartbox{position:relative;width:100%}
.legend{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:13px;color:var(--tx);margin:4px 0}
.legend span{display:inline-flex;align-items:center;gap:5px;white-space:nowrap}
.note{font-size:13px;color:var(--tx2);margin-top:4px}
svg text{font-family:inherit}
svg .tick{fill:var(--tx2);font-size:12px;font-variant-numeric:tabular-nums}
svg .lbl{fill:var(--tx);font-size:13px}
svg .vlbl{fill:var(--tx);font-size:12px;font-variant-numeric:tabular-nums}
svg .halo{paint-order:stroke;stroke:#191919;stroke-width:4px;stroke-linejoin:round}
svg [data-id]{cursor:pointer}
#barsbox{max-height:640px;overflow-y:auto}
#curves{display:grid;gap:10px}
.panel{background:#151515;border:1px solid var(--line);border-radius:8px;padding:6px 8px 2px}
.panel.sel{border-color:#efefef}
.panel .pt{font-size:13px;display:flex;justify-content:space-between;gap:6px;white-space:nowrap}
.tiles{display:flex;flex-wrap:wrap;gap:10px;margin-bottom:8px}
.tile{background:#151515;border:1px solid var(--line);border-radius:8px;padding:6px 12px;min-width:150px}
.tile .k{color:var(--tx2);font-size:13px}
.tile .v{font-size:22px;font-variant-numeric:tabular-nums}
.tile .v small{font-size:14px;color:var(--tx2)}
.ratios{display:flex;flex-wrap:wrap;gap:8px;margin-top:6px}
.ratio{background:#151515;border:1px solid var(--line);border-radius:8px;padding:4px 10px;font-size:13px}
.ratio .rv{font-size:16px;font-variant-numeric:tabular-nums;margin:0 6px}
/* tooltip */
#tip{position:fixed;z-index:100;pointer-events:none;background:#262626;border:1px solid rgba(255,255,255,0.18);border-radius:6px;padding:6px 9px;font-size:13px;max-width:340px;display:none;box-shadow:0 4px 16px rgba(0,0,0,0.5)}
#tip .tt{font-weight:600}
#tip table{border-collapse:collapse;margin-top:3px}
#tip td{padding:0 0 0 10px;font-variant-numeric:tabular-nums}
#tip td:first-child{padding-left:0;color:var(--tx2)}
#tip td.num{text-align:right}
/* drawer */
#drawer{position:fixed;top:0;right:0;bottom:0;width:min(560px,calc(100vw - 40px));background:#141414;border-left:1px solid rgba(255,255,255,0.16);z-index:50;overflow-y:auto;padding:12px 16px 40px;transform:translateX(105%);transition:transform .15s ease-out;box-shadow:-8px 0 24px rgba(0,0,0,0.5)}
#drawer.open{transform:none}
.dtop{position:sticky;top:-12px;margin:-12px -16px 6px;padding:10px 16px 8px;background:#141414;display:flex;justify-content:space-between;align-items:center;gap:10px;z-index:3;border-bottom:1px solid var(--line)}
.kv{display:grid;grid-template-columns:1fr auto;gap:0;font-size:13px}
.kv div:nth-child(2n){padding-left:12px}
.kv div{padding:1px 0;border-bottom:1px solid rgba(255,255,255,0.05)}
.kvg{display:grid;grid-template-columns:1fr 1fr;gap:0 18px}
table.mini{border-collapse:collapse;font-size:13px;width:100%}
table.mini th,table.mini td{padding:2px 6px;border-bottom:1px solid var(--line);white-space:nowrap}
table.mini th{color:var(--tx2);font-weight:400;text-align:right}
table.mini th:first-child,table.mini td:first-child{text-align:left}
table.mini tr.cur td{background:#2b2f36}
table.cmp td.best{font-weight:700}
table.cmp td.best::before{content:"★ ";color:var(--tx)}
.empty{color:var(--tx2);padding:18px;text-align:center}
</style>
</head>
<body>
<script type="application/json" id="data">/*__DATA__*/</script>
<header class="top">
  <h1>마법 밸런스 리포트 <span class="sub">마법 65종 · 측정값</span></h1>
  <span class="sub" id="dates"></span>
</header>
<div id="filters"></div>
<main>
  <section class="card"><details class="how" id="how" open><summary>읽는 법</summary><div id="howbody"></div></details></section>
  <section class="card" id="sec-targets"><h2>목표 달성 현황 <span class="sub">진화·융합의 성장 배율이 목표 구간 안에 있는지 (필터 적용)</span></h2><div id="targets"></div></section>
  <section class="card" id="sec-table">
    <div class="toolbar">
      <h2 style="margin:0 8px 0 0">마법 표</h2>
      <label>기본 마법 레벨</label><span id="lvsw"></span>
      <label style="margin-left:10px">열 묶음</label><span id="grpsw"></span>
      <button class="btn" id="csv" style="margin-left:auto">CSV 내보내기</button>
    </div>
    <div id="tblwrap"></div>
    <div class="note">머리글을 누르면 정렬(한 번 더 누르면 반대 방향). 행을 누르면 상세 패널이 열립니다. 왼쪽 상자를 체크하면 비교에 고정(최대 4개). ≈ = 시드 간 편차가 커서 믿기 어려운 값.</div>
  </section>
  <section class="card" id="sec-compare"><h2>비교 <span class="sub">고정한 마법을 나란히 (최대 4개)</span></h2><div id="compare"></div></section>
  <div class="row2">
    <section class="card" id="sec-scatter"><h2 id="sc-title">산점도</h2>
      <div class="toolbar"><label>가로축</label><select id="sx"></select><button class="btn" id="lx">로그</button>
      <label style="margin-left:8px">세로축</label><select id="sy"></select><button class="btn" id="ly">로그</button>
      <label style="margin-left:8px">기준선</label><select id="med"><option value="grade">등급별 중앙값</option><option value="all">전체 중앙값</option><option value="none">없음</option></select></div>
      <div class="legend" id="sc-legend"></div><div class="chartbox" id="scatter"></div><div class="note" id="sc-note"></div></section>
    <section class="card" id="sec-bars"><h2 id="bar-title">순위 막대</h2>
      <div class="toolbar"><label>지표</label><select id="bm"></select><label style="margin-left:8px">보기</label>
      <select id="bv"><option value="all">필터된 전체</option><option value="top">상위 15</option><option value="bottom">하위 15</option></select></div>
      <div class="legend" id="bar-legend"></div><div class="chartbox" id="barsbox"></div><div class="note" id="bar-note"></div></section>
  </div>
  <section class="card" id="sec-curves"><h2 id="cv-title">레벨 성장 곡선</h2>
    <div class="toolbar"><label>지표</label><select id="cm"><option value="hps">초당 피해</option><option value="dpc">시전당 피해</option><option value="V">종합 V</option><option value="hpm">마나당 피해</option></select>
    <button class="btn" id="cs">같은 세로 눈금</button><span class="note" style="margin:0">기본 마법 10종만 레벨이 있습니다 (진화·융합은 단일 형태). 흰 점 = 표에서 고른 레벨.</span></div>
    <div id="curves"></div></section>
  <div class="row2">
    <section class="card" id="sec-chain"><h2 id="ch-title">성장 사슬</h2>
      <div class="toolbar"><label>마법</label><select id="chs"></select><label style="margin-left:8px">지표</label><select id="chm"></select></div>
      <div id="chain"></div></section>
    <section class="card" id="sec-fusion"><h2 id="fu-title">융합 대 재료</h2>
      <div class="toolbar"><label>융합</label><select id="fu"></select><label style="margin-left:8px">지표</label><select id="fm"></select></div>
      <div id="fusion"></div></section>
  </div>
</main>
<aside id="drawer" aria-label="상세"></aside>
<div id="tip"></div>
<script>
(function () {
'use strict';
var D = JSON.parse(document.getElementById('data').textContent);
var SP = D.spells, BY = {};
SP.forEach(function (s) { BY[s.id] = s; });
var GRADE = { base: { ko: '기본', c: '#338ced' }, evo: { ko: '진화', c: '#e76624' }, fus: { ko: '융합', c: '#00a888' } };
var GRADES = ['base', 'evo', 'fus'];
var INPUT = { rapid: '연사', tap: '단발', channel: '집중', sustained: '지속' };
var INPUTS = ['rapid', 'tap', 'channel', 'sustained'];
var SHAPE = { rapid: 'circle', tap: 'square', channel: 'triangle', sustained: 'diamond' };
var ELS = Object.keys(D.elements);
var TOTAL = SP.length;
var SURF = '#191919';
function $(s) { return document.querySelector(s); }
function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function isNum(v) { return typeof v === 'number' && isFinite(v); }
function fmt(v, dec) {
  if (!isNum(v)) return '—';
  if (Math.abs(v) < 0.5 * Math.pow(10, -dec)) v = 0;
  return v.toLocaleString('ko-KR', { minimumFractionDigits: dec, maximumFractionDigits: dec });
}
function fmtPct(v) { return isNum(v) ? fmt(v * 100, 0) + '%' : '—'; }
function median(a) { var s = a.filter(isNum).sort(function (x, y) { return x - y; }); return s.length ? s[Math.floor(s.length / 2)] : NaN; }
function elChip(e) { var d = D.elements[e]; return '<span class="el"><i style="background:' + d.color + '"></i>' + esc(d.ko) + '</span>'; }
function gradeChip(g) { return '<span class="el"><i style="background:' + GRADE[g].c + '"></i>' + GRADE[g].ko + '</span>'; }
function recOf(s, lv) { lv = lv || S.lv; return s.lv[Math.min(lv, s.lv.length) - 1]; }
function lastRec(s) { return s.lv[s.lv.length - 1]; }
function nameOf(id) { return BY[id] ? BY[id].ko : id; }

// ---- status (pass / fail) badges: colour + icon + word
function st(code) {
  if (code === 'ok') return { cls: 'ok', txt: '✓ 달성' };
  if (code === 'high') return { cls: 'warn', txt: '▲ 초과' };
  if (code === 'low') return { cls: 'bad', txt: '▼ 미달' };
  return { cls: '', txt: '—' };
}
function badge(code) { var b = st(code); return b.cls ? '<span class="badge ' + b.cls + '">' + b.txt + '</span>' : ''; }
function bandTxt(b) { return b[1] == null ? '≥ ' + fmt(b[0], 1) : fmt(b[0], 1) + '–' + fmt(b[1], 1); }

// ---- columns
var GROUPS = [{ k: 'info', ko: '기본 정보' }, { k: 'verdict', ko: '종합' }, { k: 'eff', ko: '효율' }, { k: 'ctrl', ko: '제어·팀' }, { k: 'boss', ko: '보스' }, { k: 'goal', ko: '성장 목표' }];
var COLS = [];
function col(k, ko, grp, dec, o) {
  var c = { k: k, ko: ko, grp: grp, dec: dec, num: true, better: 'hi', pct: false, u: null, axis: true, desc: '' };
  for (var p in (o || {})) c[p] = o[p];
  if (!c.get) c.get = function (s, r) { return r[k]; };
  COLS.push(c); return c;
}
var ratioGet = function (key) { return function (s) { return s.fus ? s.fus[key].x : null; }; };
col('grade', '등급', 'info', 0, { num: false, axis: false, better: 0, get: function (s) { return GRADES.indexOf(s.grade); }, show: function (s) { return gradeChip(s.grade); } });
col('input', '방식', 'info', 0, { num: false, axis: false, better: 0, get: function (s) { return INPUTS.indexOf(s.input); }, show: function (s) { return INPUT[s.input]; } });
col('el', '원소', 'info', 0, { num: false, axis: false, better: 0, get: function (s) { return ELS.indexOf(s.elements[0]) * 10 + (s.elements[1] ? ELS.indexOf(s.elements[1]) : 0); }, show: function (s) { return s.elements.map(elChip).join(''); } });
col('dpc', '시전당 피해', 'info', 0, { desc: '카드에 보이는 레벨 수치(장비·패시브 없음). 투사체 수가 레벨에 따라 바뀌면 피해 × 개수.' });
col('cd', '재사용 대기', 'info', 2, { better: 'lo', unit: '초', desc: '카드의 재사용 대기(초). 집중형은 없음.' });
col('mana', '마나', 'info', 1, { better: 'lo', desc: '시전당 마나 (집중형은 초당 마나, “/초” 표시).' });
col('dpsRef', '기준 초당 피해', 'info', 0, { desc: '게임 카드가 쓰는 기준 초당 피해(dpsRef.ts).' });
col('V', '종합 V', 'verdict', 2, { desc: 'V = 0.55·D + 0.20·min(3, C) + 0.25·T. 1.0 = Lv5 기본 마법 중앙값.' });
col('D', 'D 피해', 'verdict', 2, { desc: '초당 피해 ÷ Lv5 기본 마법 중앙값.' });
col('C', 'C 제어', 'verdict', 2, { desc: '(무력화 + 0.5 × 둔화) 적-초 / 초 ÷ Lv5 기본 마법 중앙값.' });
col('T', 'T 팀', 'verdict', 2, { desc: '화염구 / 연쇄 번개와 함께 들었을 때 팀 전체 초당 피해 ÷ 같은 상대의 Lv5 기본 중앙값 (평균).' });
col('Vr', 'V 실전 체력', 'verdict', 2, { desc: '같은 V를 10분 체력(×1) 20마리 무리 경기장의 D로 계산. 넘친 피해가 손해가 됩니다.' });
col('gRatio', '그룹 중앙값 대비', 'verdict', 2, { better: 0, desc: 'V ÷ (같은 방식 · 같은 등급 · 같은 레벨대) 그룹의 V 중앙값.', show: function (s, r) { return '×' + fmt(r.gRatio, 2); } });
col('flag', '표시', 'verdict', 0, { num: false, axis: false, better: 0, get: function (s, r) { return r.gRatio; }, show: function (s, r) { return flagsHtml(s, r); } });
col('hps', '초당 피해', 'eff', 0, { u: 'hps', desc: '예산 모드(마나 100 시작, 재생만) 45초 동안 적 체력을 깎은 양 / 초 (넘친 피해 제외).' });
col('kps', '초당 처치', 'eff', 2, { u: 'kps', desc: '예산 모드 처치 수 / 초 (적 체력 ×24라 작게 나옵니다).' });
col('hpm', '마나당 피해', 'eff', 1, { u: 'hpm', desc: '마나 무제한 측정, 깎은 체력 ÷ 쓴 마나 (시드 3개 중앙값).' });
col('mps', '초당 마나', 'eff', 1, { better: 'lo', desc: '예산 모드에서 실제로 쓴 마나 / 초.' });
col('S', '효율 S', 'eff', 1, { desc: '마나당 피해, 적 4마리 무리.' });
col('L', '효율 L', 'eff', 1, { desc: '마나당 피해, 적 20마리 무리.' });
col('still', '효율 정지', 'eff', 1, { desc: '마나당 피해, 플레이어가 제자리에 서 있을 때.' });
col('eliteHps', '정예 초당 피해', 'eff', 0, { desc: '정예 한 마리씩 상대, 마나 무제한.' });
col('eliteHpm', '정예 마나당 피해', 'eff', 1, {});
col('ctrl', '무력화/초', 'ctrl', 2, { desc: '빙결·기절·속박·공포·공중·정지 상태였던 적-초 / 초 (예산 모드).' });
col('slow', '둔화/초', 'ctrl', 2, { desc: '둔화 가중 적-초 / 초 (예산 모드).' });
col('ctrlPm', '마나당 무력화', 'ctrl', 2, {});
col('team', '화염구 동반 상승분', 'ctrl', 0, { u: 'team', desc: '(이 마법 + 화염구) − 화염구 혼자, 같은 마나 예산의 초당 피해 차이. 음수 = 마나를 나눠 써서 손해.' });
col('team2', '보조 파트너 상승분', 'ctrl', 0, { u: 'team2', desc: '화염구와 반응이 없거나 전제 조건이 있는 마법만: 지정 파트너와 함께일 때의 상승분.', show: function (s, r) { return r.team2 == null ? '—' : fmt(r.team2, 0) + (r.u.team2 ? '<span class="u">≈</span>' : '') + ' <span class="muted">(' + esc(nameOf(r.partner)) + ')</span>'; } });
col('rx', '반응 비중', 'ctrl', 2, { pct: true, better: 0, desc: '화염구와 함께일 때 전체 피해 중 원소 반응 피해의 비율.' });
col('prevent', '받는 피해 감소/초', 'ctrl', 1, { desc: '화염구 혼자일 때보다 플레이어가 덜 맞은 피해 / 초.' });
col('bossDps', '보스 초당 피해', 'boss', 0, { desc: '실제 보스를 고정(패턴 끔), 7 m, 마나 무제한, 20초. 최종 레벨에서만 측정.' });
col('bossDpsA', '보스 + 잡몹', 'boss', 0, { desc: '같은 측정에 2초마다 잡몹 하나 추가.' });
col('bossDpm', '보스 마나당 피해', 'boss', 1, {});
col('bossRatio', '보스 등급 대비', 'boss', 2, { pct: true, desc: '두 보스 초당 피해 중 큰 값 ÷ 같은 등급의 중앙값. 50% 미만 = 보스에 약함.' });
col('evoR', '진화 ÷ 기본 Lv5', 'goal', 2, { better: 0, desc: '진화 V ÷ 자기 기본 마법 Lv5 V. 목표 1.6–1.9.', get: function (s) { return s.evo ? s.evo.ratio : null; }, badge: function (s) { return s.evo ? s.evo.st : null; } });
col('fa', 'a ÷ 더 강한 진화', 'goal', 2, { better: 0, desc: '융합 V ÷ 두 재료의 진화 중 강한 쪽 V. 목표 ≥ 1.4.', get: ratioGet('a'), badge: function (s) { return s.fus ? s.fus.a.st : null; } });
col('fb', 'b ÷ 두 Lv5 함께', 'goal', 2, { better: 0, desc: '융합 V ÷ 두 재료 Lv5를 함께 들었을 때 V. 목표 1.5–1.8.', get: ratioGet('b'), badge: function (s) { return s.fus ? s.fus.b.st : null; } });
col('fc', 'c ÷ 두 진화 함께', 'goal', 2, { better: 0, desc: '융합 V ÷ 두 재료의 진화를 함께 들었을 때 V. 목표 0.9–1.1.', get: ratioGet('c'), badge: function (s) { return s.fus ? s.fus.c.st : null; } });
col('fd', 'd ÷ 융합 중앙값', 'goal', 2, { better: 0, desc: '융합 V ÷ 융합 45종의 V 중앙값. 목표 0.8–1.3.', get: ratioGet('d'), badge: function (s) { return s.fus ? s.fus.d.st : null; } });
var CB = {}; COLS.forEach(function (c) { CB[c.k] = c; });
var AXES = COLS.filter(function (c) { return c.num && c.axis; });
function unitOf(c, r) { return c.k === 'mana' && r && r.manaPerSec ? '/초' : ''; }
function valText(c, s, r) {
  var v = c.get(s, r);
  if (c.show && c.k !== 'gRatio') return c.show(s, r);
  if (c.k === 'gRatio') return isNum(v) ? '×' + fmt(v, 2) : '—';
  var t = c.pct ? fmtPct(v) : fmt(v, (c.k === 'dpc' && isNum(v) && Math.abs(v) < 10) ? 1 : c.dec);
  if (isNum(v)) t += unitOf(c, r);
  if (c.u && r.u && r.u[c.u]) t += '<span class="u" title="시드 간 편차 35% 초과">≈</span>';
  if (c.badge) { var b = c.badge(s); if (b) t += ' ' + badge(b); }
  if (c.k === 'bossRatio' && isNum(v) && v < 0.5) t += ' <span class="badge warn">⚠ 보스에 약함</span>';
  return t;
}
function plainVal(c, s, r) { var v = c.get(s, r); return c.pct ? fmtPct(v) : fmt(v, c.dec) + (isNum(v) ? unitOf(c, r) : ''); }
function flagsHtml(s, r) {
  var a = [];
  if (r.flag === '▲') a.push('<span class="flag" title="그룹 중앙값의 1.8배 초과">▲ 강함</span>');
  if (r.flag === '▼') a.push('<span class="flag" title="그룹 중앙값의 1/1.8 미만">▼ 약함</span>');
  if (s.weakBoss) a.push('<span class="badge warn" title="보스 초당 피해가 같은 등급 중앙값의 50% 미만">⚠ 보스에 약함</span>');
  if (r.arenas) a.push('<span class="muted" title="두 경기장(×24 체력 / 실전 체력)의 V가 1.5배 넘게 다름">⚖ 경기장 차이</span>');
  if (r.note) a.push('<span class="muted">' + esc(r.note) + '</span>');
  return a.join(' ');
}

// ---- state (kept in the URL hash)
var DEF = { g: [], i: [], e: [], q: '', out: 0, wb: 0, miss: 0, sort: 'V', dir: -1, sel: '', lv: 5, sx: 'mps', sy: 'hps', lx: 0, ly: 0, med: 'grade',
  bm: 'V', bv: 'all', cm: 'hps', cs: 0, chm: 'V', fm: 'V', fu: '', pin: [], hg: [], dp: 0 };
var S = {};
function loadState() {
  var h = {}; try { var p = new URLSearchParams(location.hash.slice(1)); p.forEach(function (v, k) { h[k] = v; }); } catch (e) { h = {}; }
  for (var k in DEF) {
    var d = DEF[k];
    if (!(k in h)) { S[k] = Array.isArray(d) ? d.slice() : d; continue; }
    if (Array.isArray(d)) S[k] = h[k] ? h[k].split(',') : [];
    else if (typeof d === 'number') { var n = Number(h[k]); S[k] = isFinite(n) ? n : d; }
    else S[k] = h[k];
  }
  if (!CB[S.sort] && S.sort !== 'name') S.sort = 'V';
  if (!CB[S.sx] || !CB[S.sx].axis) S.sx = DEF.sx;
  if (!CB[S.sy] || !CB[S.sy].axis) S.sy = DEF.sy;
  if (!CB[S.bm] || !CB[S.bm].axis) S.bm = DEF.bm;
  if (S.sel && !BY[S.sel]) S.sel = '';
  if (S.fu && (!BY[S.fu] || !BY[S.fu].fus)) S.fu = '';
  S.pin = S.pin.filter(function (id) { return BY[id]; }).slice(0, 4);
  S.lv = Math.max(1, Math.min(5, Math.round(S.lv)));
}
function saveState() {
  var p = new URLSearchParams();
  for (var k in DEF) {
    var v = S[k], d = DEF[k];
    if (Array.isArray(d)) { if (v.length) p.set(k, v.join(',')); }
    else if (v !== d) p.set(k, String(v));
  }
  var s = p.toString();
  try { history.replaceState(null, '', s ? '#' + s : location.pathname + location.search); } catch (e) { location.hash = s; }
}

// ---- filtering and sorting
function missed(s) {
  if (s.evo) return s.evo.st !== 'ok';
  if (s.fus) return ['a', 'b', 'c', 'd'].some(function (k) { return s.fus[k].st !== 'ok'; });
  return false;
}
function pass(s) {
  if (S.g.length && S.g.indexOf(s.grade) < 0) return false;
  if (S.i.length && S.i.indexOf(s.input) < 0) return false;
  if (S.e.length && !s.elements.some(function (e) { return S.e.indexOf(e) >= 0; })) return false;
  if (S.q) { var q = S.q.trim().toLowerCase(); if (q && s.ko.toLowerCase().indexOf(q) < 0 && s.id.toLowerCase().indexOf(q) < 0) return false; }
  var r = recOf(s);
  if (S.out && !r.flag) return false;
  if (S.wb && !s.weakBoss) return false;
  if (S.miss && !missed(s)) return false;
  return true;
}
function listNow() {
  var c = CB[S.sort] || CB.V, dir = S.dir;
  var L = SP.filter(pass).map(function (s) { return { s: s, r: recOf(s) }; });
  if (S.sort === 'name') return L.sort(function (a, b) { return a.s.ko.localeCompare(b.s.ko, 'ko') * dir; });
  L.sort(function (a, b) {
    var x = c.get(a.s, a.r), y = c.get(b.s, b.r), fx = isNum(x), fy = isNum(y);
    if (!fx && !fy) return a.s.ko < b.s.ko ? -1 : 1;
    if (!fx) return 1; if (!fy) return -1;
    if (x === y) return a.s.ko < b.s.ko ? -1 : 1;
    return (x - y) * dir;
  });
  return L;
}

// ---- tooltip
var TIPS = [];
function tipAttr(html) { TIPS.push(html); return ' data-t="' + (TIPS.length - 1) + '"'; }
function tipTable(pairs) { return '<table>' + pairs.map(function (p) { return '<tr><td>' + p[0] + '</td><td class="num">' + p[1] + '</td></tr>'; }).join('') + '</table>'; }
function spellTip(s, pairs, lvl) {
  var head = '<div class="tt">' + esc(s.ko) + ' <span class="idt">' + s.id + (lvl ? ' · Lv' + lvl : '') + '</span></div>';
  var meta = '<div class="muted">' + gradeChip(s.grade) + INPUT[s.input] + ' · ' + s.elements.map(elChip).join('') + '</div>';
  return head + meta + tipTable(pairs || []);
}
var tip = $('#tip');
document.addEventListener('mouseover', function (ev) {
  var t = ev.target.closest ? ev.target.closest('[data-t]') : null;
  if (!t) { tip.style.display = 'none'; return; }
  var h = TIPS[+t.getAttribute('data-t')];
  if (!h) return;
  tip.innerHTML = h; tip.style.display = 'block';
});
document.addEventListener('mousemove', function (ev) {
  if (tip.style.display !== 'block') return;
  var w = tip.offsetWidth, h = tip.offsetHeight, x = ev.clientX + 14, y = ev.clientY + 14;
  if (x + w > innerWidth - 6) x = ev.clientX - w - 14;
  if (y + h > innerHeight - 6) y = ev.clientY - h - 14;
  tip.style.left = Math.max(4, x) + 'px'; tip.style.top = Math.max(4, y) + 'px';
});
document.addEventListener('click', function (ev) {
  var t = ev.target.closest ? ev.target.closest('svg [data-id], .panel[data-id]') : null;
  if (t) { select(t.getAttribute('data-id'), true); }
});

// ---- scales
function niceStep(range, n) {
  var raw = range / Math.max(1, n), p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
}
function linAxis(lo, hi, r0, r1, n, zero) {
  if (zero) { lo = Math.min(0, lo); hi = Math.max(0, hi); }
  if (!(hi > lo)) { hi = lo + (Math.abs(lo) || 1); }
  var step = niceStep(hi - lo, n || 5);
  var a = Math.floor(lo / step) * step, b = Math.ceil(hi / step) * step;
  var ticks = []; for (var v = a; v <= b + step * 1e-6; v += step) ticks.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  var f = function (v) { return r0 + (v - a) / (b - a) * (r1 - r0); };
  var dec = step >= 1 ? 0 : Math.min(3, Math.ceil(-Math.log10(step)));
  return { f: f, ticks: ticks, lo: a, hi: b, dec: dec, log: false };
}
function logAxis(lo, hi, r0, r1) {
  var e0 = Math.floor(Math.log10(lo)), e1 = Math.ceil(Math.log10(hi));
  if (e1 === e0) e1++;
  var a = Math.pow(10, e0), b = Math.pow(10, e1);
  var f = function (v) { return r0 + (Math.log10(v) - e0) / (e1 - e0) * (r1 - r0); };
  var ticks = [], mult = (e1 - e0) <= 2 ? [1, 2, 5] : (e1 - e0) <= 4 ? [1, 3] : [1];
  for (var e = e0; e <= e1; e++) mult.forEach(function (m) { var v = m * Math.pow(10, e); if (v >= a && v <= b) ticks.push(v); });
  return { f: f, ticks: ticks, lo: a, hi: b, dec: -1, log: true };
}
function tickTxt(ax, v) {
  if (ax.log) { return v >= 1 ? fmt(v, 0) : fmt(v, Math.min(3, Math.ceil(-Math.log10(v)))); }
  return fmt(v, ax.dec);
}
function txt(x, y, s, cls, anchor, extra) { return '<text x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" class="' + (cls || 'tick') + '"' + (anchor ? ' text-anchor="' + anchor + '"' : '') + (extra || '') + '>' + s + '</text>'; }
function line(x1, y1, x2, y2, stroke, w, dash) { return '<line x1="' + x1.toFixed(1) + '" y1="' + y1.toFixed(1) + '" x2="' + x2.toFixed(1) + '" y2="' + y2.toFixed(1) + '" stroke="' + stroke + '" stroke-width="' + (w || 1) + '"' + (dash ? ' stroke-dasharray="' + dash + '"' : '') + '/>'; }
function marker(shape, x, y, fill, size) {
  var r = (size || 10) / 2, ring = ' fill="' + fill + '" stroke="' + SURF + '" stroke-width="2"';
  if (shape === 'square') return '<rect x="' + (x - r * 0.9).toFixed(1) + '" y="' + (y - r * 0.9).toFixed(1) + '" width="' + (r * 1.8).toFixed(1) + '" height="' + (r * 1.8).toFixed(1) + '"' + ring + '/>';
  if (shape === 'triangle') return '<path d="M' + x.toFixed(1) + ',' + (y - r * 1.15).toFixed(1) + 'L' + (x + r * 1.1).toFixed(1) + ',' + (y + r * 0.8).toFixed(1) + 'L' + (x - r * 1.1).toFixed(1) + ',' + (y + r * 0.8).toFixed(1) + 'Z"' + ring + '/>';
  if (shape === 'diamond') return '<path d="M' + x.toFixed(1) + ',' + (y - r * 1.2).toFixed(1) + 'L' + (x + r * 1.2).toFixed(1) + ',' + y.toFixed(1) + 'L' + x.toFixed(1) + ',' + (y + r * 1.2).toFixed(1) + 'L' + (x - r * 1.2).toFixed(1) + ',' + y.toFixed(1) + 'Z"' + ring + '/>';
  return '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + r.toFixed(1) + '"' + ring + '/>';
}
function shapeIcon(shape, fill) { return '<svg width="14" height="14" viewBox="0 0 14 14">' + marker(shape, 7, 7.5, fill || '#9c9c9c', 10).replace('stroke="' + SURF + '"', 'stroke="none"') + '</svg>'; }
function svgOpen(w, h) { return '<svg width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" xmlns="http://www.w3.org/2000/svg">'; }
function gradeLegend(extra) {
  return GRADES.map(function (g) { return '<span><i class="sw" style="background:' + GRADE[g].c + '"></i>' + GRADE[g].ko + '</span>'; }).join('') + (extra || '');
}
function axisLabel(c) { return c.ko + (c.pct ? ' (%)' : c.unit ? ' (' + c.unit + ')' : ''); }

// ---- horizontal bars (ranked / chain / fusion): one row per item, name left, value at the bar end
function hbars(items, W, o) {
  o = o || {};
  var rowH = 22, barH = 14, top = 26, labW = o.labW || 150, valW = 64;
  var vals = []; items.forEach(function (it) { if (isNum(it.v)) vals.push(it.v); if (it.band) { if (isNum(it.band[0])) vals.push(it.band[0]); if (isNum(it.band[1])) vals.push(it.band[1]); } if (isNum(it.tick)) vals.push(it.tick); });
  if (!vals.length) return '<div class="empty">표시할 값이 없습니다.</div>';
  var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
  var negPad = lo < 0 ? 52 : 0;
  var ax = linAxis(lo, hi, labW + negPad, W - valW, Math.max(4, Math.floor((W - labW - valW) / 80)), true);
  var H = top + items.length * rowH + 6, x0 = ax.f(0);
  var g = svgOpen(W, H);
  ax.ticks.forEach(function (t) { var x = ax.f(t); g += line(x, top - 4, x, H - 4, t === 0 ? '#474747' : '#303030', 1); g += txt(x, top - 9, tickTxt(ax, t) + (o.pct ? '%' : ''), 'tick', 'middle'); });
  items.forEach(function (it, i) {
    var y = top + i * rowH, yb = y + (rowH - barH) / 2;
    if (it.band) {
      var b0 = ax.f(Math.max(ax.lo, it.band[0])), b1 = ax.f(it.band[1] == null ? ax.hi : Math.min(ax.hi, it.band[1]));
      g += '<rect x="' + b0.toFixed(1) + '" y="' + (y + 1) + '" width="' + Math.max(1, b1 - b0).toFixed(1) + '" height="' + (rowH - 2) + '" fill="rgba(255,255,255,0.10)" stroke="#9c9c9c" stroke-width="1" stroke-dasharray="3 3"/>';
    }
    var lab = it.label;
    g += txt(labW - 8, y + rowH / 2 + 4.5, esc(lab), 'lbl', 'end', it.bold ? ' font-weight="700"' : '');
    if (isNum(it.v)) {
      var x1 = ax.f(it.v), w = Math.abs(x1 - x0), r = Math.min(4, w, barH / 2), pos = it.v >= 0;
      if (w > 0.5) {
        var d = pos ? 'M' + x0.toFixed(1) + ',' + yb + 'H' + (x1 - r).toFixed(1) + 'Q' + x1.toFixed(1) + ',' + yb + ' ' + x1.toFixed(1) + ',' + (yb + r) + 'V' + (yb + barH - r) + 'Q' + x1.toFixed(1) + ',' + (yb + barH) + ' ' + (x1 - r).toFixed(1) + ',' + (yb + barH) + 'H' + x0.toFixed(1) + 'Z'
          : 'M' + x0.toFixed(1) + ',' + yb + 'H' + (x1 + r).toFixed(1) + 'Q' + x1.toFixed(1) + ',' + yb + ' ' + x1.toFixed(1) + ',' + (yb + r) + 'V' + (yb + barH - r) + 'Q' + x1.toFixed(1) + ',' + (yb + barH) + ' ' + (x1 + r).toFixed(1) + ',' + (yb + barH) + 'H' + x0.toFixed(1) + 'Z';
        g += '<path d="' + d + '" fill="' + it.color + '"' + (it.sel ? ' stroke="#efefef" stroke-width="1.5"' : '') + '/>';
      }
      if (isNum(it.tick)) { var xt = ax.f(it.tick); g += '<rect x="' + (xt - 1).toFixed(1) + '" y="' + (y + 1) + '" width="2" height="' + (rowH - 2) + '" fill="#efefef"/>'; }
      g += txt(pos ? x1 + 5 : x1 - 5, y + rowH / 2 + 4, it.vt || fmt(it.v, o.dec || 0), 'vlbl halo', pos ? 'start' : 'end');
    } else g += txt(x0 + 5, y + rowH / 2 + 4, '측정 없음', 'tick', 'start');
    g += '<rect x="0" y="' + y + '" width="' + W + '" height="' + rowH + '" fill="transparent"' + (it.tip ? tipAttr(it.tip) : '') + (it.id ? ' data-id="' + it.id + '"' : '') + '/>';
  });
  return g + '</svg>';
}

// ---- filter bar
function chip(kind, val, label, on, sw) { return '<button class="chip' + (on ? ' on' : '') + '" data-f="' + kind + '" data-v="' + val + '">' + (sw ? '<i class="sw" style="background:' + sw + '"></i>' : '') + label + '</button>'; }
function renderFilters() {
  var h = '';
  h += '<div class="fgroup" title="등급 (아무것도 안 고르면 전체)">' + GRADES.map(function (g) { return chip('g', g, GRADE[g].ko, S.g.indexOf(g) >= 0, GRADE[g].c); }).join('') + '</div><span class="sep"></span>';
  h += '<div class="fgroup" title="시전 방식 (아무것도 안 고르면 전체)">' + INPUTS.map(function (i) { return chip('i', i, INPUT[i], S.i.indexOf(i) >= 0); }).join('') + '</div><span class="sep"></span>';
  h += '<div class="fgroup" title="원소 (고른 원소를 하나라도 가진 마법)">' + ELS.map(function (e) { return chip('e', e, D.elements[e].ko, S.e.indexOf(e) >= 0); }).join('') + '</div><span class="sep"></span>';
  h += '<div class="fgroup"><input id="q" type="search" placeholder="이름·id" title="한국어 이름 또는 id로 검색" value="' + esc(S.q) + '"></div>';
  h += '<div class="fgroup">' + chip('out', 1, '이상치만', !!S.out).replace('<button', '<button title="▲ / ▼ 표시가 있는 마법만 (현재 레벨)"') +
    chip('wb', 1, '보스에 약함', !!S.wb).replace('<button', '<button title="보스 초당 피해가 같은 등급 중앙값의 50% 미만"') +
    chip('miss', 1, '목표 미달', !!S.miss).replace('<button', '<button title="성장 목표 구간을 벗어난 진화·융합 (미달 또는 초과)"') + '</div>';
  h += '<button class="btn" id="reset">초기화</button>';
  h += '<span id="count"></span>';
  $('#filters').innerHTML = h;
  $('#q').addEventListener('input', function () { S.q = this.value; update(); });
}
$('#filters').addEventListener('click', function (ev) {
  var b = ev.target.closest('[data-f]');
  if (b) {
    var k = b.getAttribute('data-f'), v = b.getAttribute('data-v');
    if (k === 'out' || k === 'wb' || k === 'miss') S[k] = S[k] ? 0 : 1;
    else { var a = S[k], i = a.indexOf(v); if (i >= 0) a.splice(i, 1); else a.push(v); }
    b.classList.toggle('on');
    update(); return;
  }
  if (ev.target.id === 'reset') { S.g = []; S.i = []; S.e = []; S.q = ''; S.out = 0; S.wb = 0; S.miss = 0; renderFilters(); update(); }
});

// ---- table
function visibleCols() { return COLS.filter(function (c) { return S.hg.indexOf(c.grp) < 0; }); }
function renderTable(L) {
  var cols = visibleCols(), h = '<table class="main"><thead><tr><th class="c0 txt" data-k="name" title="이름순 정렬"><span class="g">&nbsp;</span>마법' + (S.sort === 'name' ? '<span class="arrow">' + (S.dir < 0 ? '▼' : '▲') + '</span>' : '') + '</th>';
  var prevG = '';
  cols.forEach(function (c) {
    var arrow = S.sort === c.k ? '<span class="arrow">' + (S.dir < 0 ? '▼' : '▲') + '</span>' : '';
    var gs = c.grp !== prevG ? ' gs' : ''; prevG = c.grp;
    var gname = ''; GROUPS.forEach(function (g) { if (g.k === c.grp) gname = g.ko; });
    h += '<th class="' + (c.num ? '' : 'txt') + gs + '" data-k="' + c.k + '" title="' + esc(c.ko + (c.desc ? ' — ' + c.desc : '')) + '"><span class="g">' + (gs ? gname : '&nbsp;') + '</span>' + c.ko + arrow + '</th>';
  });
  h += '</tr></thead><tbody>';
  L.forEach(function (o) {
    var s = o.s, r = o.r, pinned = S.pin.indexOf(s.id) >= 0;
    var dis = !pinned && S.pin.length >= 4 ? ' disabled title="비교는 최대 4개"' : ' title="비교에 고정"';
    h += '<tr data-row="' + s.id + '"' + (S.sel === s.id ? ' class="sel"' : '') + '><td class="c0"><input type="checkbox" class="pin" data-pin="' + s.id + '"' + (pinned ? ' checked' : '') + dis + '><span class="nm">' + esc(s.ko) + '</span><span class="idt">' + s.id + '</span>' + (s.grade === 'base' ? '<span class="lvb">Lv' + r.level + '</span>' : '') + '</td>';
    prevG = '';
    cols.forEach(function (c) {
      var gs = c.grp !== prevG ? ' gs' : ''; prevG = c.grp;
      h += '<td class="' + (c.num ? 'num' : '') + gs + '">' + valText(c, s, r) + '</td>';
    });
    h += '</tr>';
  });
  if (!L.length) h += '<tr><td class="c0 empty" colspan="' + (cols.length + 1) + '">필터에 맞는 마법이 없습니다.</td></tr>';
  h += '</tbody></table>';
  var w = $('#tblwrap'), st0 = w.scrollTop, sl0 = w.scrollLeft;
  w.innerHTML = h; w.scrollTop = st0; w.scrollLeft = sl0;
}
$('#tblwrap').addEventListener('click', function (ev) {
  var pin = ev.target.closest('[data-pin]');
  if (pin) { ev.stopPropagation(); togglePin(pin.getAttribute('data-pin')); return; }
  var th = ev.target.closest('th[data-k]');
  if (th) {
    var k = th.getAttribute('data-k');
    if (S.sort === k) S.dir = -S.dir; else { S.sort = k; S.dir = k === 'name' || (CB[k] && CB[k].better === 'lo') ? 1 : -1; }
    update(); return;
  }
  var tr = ev.target.closest('tr[data-row]');
  if (tr) select(tr.getAttribute('data-row'), false);
});
function renderLevelSwitch() {
  var h = '';
  for (var l = 1; l <= 5; l++) h += '<button class="chip' + (S.lv === l ? ' on' : '') + '" data-lv="' + l + '">Lv' + l + '</button> ';
  $('#lvsw').innerHTML = h;
  $('#grpsw').innerHTML = GROUPS.map(function (g) { return '<button class="chip' + (S.hg.indexOf(g.k) < 0 ? ' on' : '') + '" data-grp="' + g.k + '">' + g.ko + '</button>'; }).join(' ');
}
$('#lvsw').addEventListener('click', function (ev) { var b = ev.target.closest('[data-lv]'); if (b) { S.lv = +b.getAttribute('data-lv'); update(); } });
$('#grpsw').addEventListener('click', function (ev) {
  var b = ev.target.closest('[data-grp]'); if (!b) return;
  var k = b.getAttribute('data-grp'), i = S.hg.indexOf(k); if (i >= 0) S.hg.splice(i, 1); else S.hg.push(k);
  update();
});

// ---- CSV of the filtered + sorted rows (all columns, raw numbers)
function csvCell(v) { v = v == null ? '' : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
function toCsv(L) {
  var head = ['이름', 'id', '레벨', '등급', '방식', '원소'];
  var cs = COLS.filter(function (c) { return c.num; });
  cs.forEach(function (c) { head.push(c.ko + (c.pct ? ' (%)' : '')); if (c.badge) head.push(c.ko + ' 판정'); });
  head.push('표시', '보스에 약함', '보조 파트너');
  var out = [head.map(csvCell).join(',')];
  L.forEach(function (o) {
    var s = o.s, r = o.r;
    var row = [s.ko, s.id, r.level, GRADE[s.grade].ko, INPUT[s.input], s.elements.map(function (e) { return D.elements[e].ko; }).join('+')];
    cs.forEach(function (c) {
      var v = c.get(s, r);
      row.push(isNum(v) ? (c.pct ? +(v * 100).toFixed(1) : +v.toFixed(Math.max(c.dec, 2))) : '');
      if (c.badge) row.push(c.badge(s) ? st(c.badge(s)).txt : '');
    });
    row.push(r.flag || '', s.weakBoss ? '예' : '', r.partner ? nameOf(r.partner) : '');
    out.push(row.map(csvCell).join(','));
  });
  return '﻿' + out.join('\r\n');
}
$('#csv').addEventListener('click', function () {
  var blob = new Blob([toCsv(listNow())], { type: 'text/csv;charset=utf-8' });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = 'spell-balance-Lv' + S.lv + '.csv';
  document.body.appendChild(a); a.click();
  setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
});

// ---- scatter
function renderScatter(L) {
  var box = $('#scatter'), W = Math.max(360, box.clientWidth), H = 450, m = { l: 66, r: 18, t: 30, b: 50 };
  var cx = CB[S.sx], cy = CB[S.sy];
  $('#sc-title').textContent = '산점도 — ' + cy.ko + ' 대 ' + cx.ko;
  var pts = [], drop = 0, ux = 0;
  L.forEach(function (o) {
    var x = cx.get(o.s, o.r), y = cy.get(o.s, o.r);
    if (!isNum(x) || !isNum(y) || (S.lx && x <= 0) || (S.ly && y <= 0)) { drop++; return; }
    if ((cx.u && o.r.u[cx.u]) || (cy.u && o.r.u[cy.u])) ux++;
    pts.push({ s: o.s, r: o.r, x: x, y: y });
  });
  $('#sc-legend').innerHTML = gradeLegend(INPUTS.map(function (i) { return '<span>' + shapeIcon(SHAPE[i]) + INPUT[i] + '</span>'; }).join('') +
    (S.med !== 'none' ? '<span><svg width="22" height="10"><line x1="0" y1="5" x2="22" y2="5" stroke="#9c9c9c" stroke-width="1.5" stroke-dasharray="4 3"/></svg>' + (S.med === 'grade' ? '등급별 중앙값(색 = 등급)' : '전체 중앙값') + '</span>' : ''));
  if (!pts.length) { box.innerHTML = '<div class="empty">표시할 점이 없습니다.</div>'; $('#sc-note').textContent = ''; return; }
  var xs = pts.map(function (p) { return p.x; }), ys = pts.map(function (p) { return p.y; });
  var xmin = Math.min.apply(null, xs), xmax = Math.max.apply(null, xs), ymin = Math.min.apply(null, ys), ymax = Math.max.apply(null, ys);
  var padx = (xmax - xmin) * 0.04 || Math.abs(xmax) * 0.2 || 1, pady = (ymax - ymin) * 0.04 || Math.abs(ymax) * 0.2 || 1;
  var ax = S.lx ? logAxis(xmin, xmax, m.l, W - m.r) : linAxis(xmin - padx, xmax + padx, m.l, W - m.r, Math.max(3, Math.floor(W / 110)), xmin >= 0 && xmin < (xmax - xmin) * 0.4);
  var ay = S.ly ? logAxis(ymin, ymax, H - m.b, m.t) : linAxis(ymin - pady, ymax + pady, H - m.b, m.t, 6, ymin >= 0 && ymin < (ymax - ymin) * 0.4);
  var g = svgOpen(W, H);
  ay.ticks.forEach(function (t) { var y = ay.f(t); g += line(m.l, y, W - m.r, y, '#303030', 1); g += txt(m.l - 6, y + 4, tickTxt(ay, t) + (cy.pct ? '%' : ''), 'tick', 'end'); });
  ax.ticks.forEach(function (t) { var x = ax.f(t); g += line(x, m.t, x, H - m.b, '#303030', 1); g += txt(x, H - m.b + 16, tickTxt(ax, t) + (cx.pct ? '%' : ''), 'tick', 'middle'); });
  g += line(m.l, H - m.b, W - m.r, H - m.b, '#474747', 1) + line(m.l, m.t, m.l, H - m.b, '#474747', 1);
  if (!ax.log && ax.lo < 0 && ax.hi > 0) g += line(ax.f(0), m.t, ax.f(0), H - m.b, '#474747', 1);
  if (!ay.log && ay.lo < 0 && ay.hi > 0) g += line(m.l, ay.f(0), W - m.r, ay.f(0), '#474747', 1);
  g += txt((m.l + W - m.r) / 2, H - 10, esc(axisLabel(cx)) + (S.lx ? ' · 로그' : ''), 'lbl', 'middle');
  g += txt(8, 14, '↑ ' + esc(axisLabel(cy)) + (S.ly ? ' · 로그' : ''), 'lbl', 'start');
  var sx = cx.pct ? 100 : 1, sy = cy.pct ? 100 : 1;
  // median reference lines
  var groups = S.med === 'grade' ? GRADES.map(function (gk) { return { c: GRADE[gk].c, p: pts.filter(function (p) { return p.s.grade === gk; }), ko: GRADE[gk].ko }; }) : S.med === 'all' ? [{ c: '#9c9c9c', p: pts, ko: '전체' }] : [];
  groups.forEach(function (G) {
    if (G.p.length < 2) return;
    var mx = median(G.p.map(function (p) { return p.x; })), my = median(G.p.map(function (p) { return p.y; }));
    var tipH = '<div class="tt">' + G.ko + ' 중앙값 (' + G.p.length + '개)</div>' + tipTable([[esc(cx.ko), fmt(mx * sx, cx.dec)], [esc(cy.ko), fmt(my * sy, cy.dec)]]);
    g += line(ax.f(mx), m.t, ax.f(mx), H - m.b, G.c, 1.5, '5 4').replace('/>', ' opacity="0.75"/>');
    g += line(m.l, ay.f(my), W - m.r, ay.f(my), G.c, 1.5, '5 4').replace('/>', ' opacity="0.75"/>');
    g += '<line x1="' + ax.f(mx).toFixed(1) + '" y1="' + m.t + '" x2="' + ax.f(mx).toFixed(1) + '" y2="' + (H - m.b) + '" stroke="transparent" stroke-width="8"' + tipAttr(tipH) + '/>';
    g += '<line x1="' + m.l + '" y1="' + ay.f(my).toFixed(1) + '" x2="' + (W - m.r) + '" y2="' + ay.f(my).toFixed(1) + '" stroke="transparent" stroke-width="8"' + tipAttr(tipH) + '/>';
  });
  // points: selected and pinned last (on top)
  var rank = function (p) { return p.s.id === S.sel ? 2 : S.pin.indexOf(p.s.id) >= 0 ? 1 : 0; };
  pts.sort(function (a, b) { return rank(a) - rank(b); });
  var labels = '';
  pts.forEach(function (p) {
    var x = ax.f(p.x), y = ay.f(p.y), sel = p.s.id === S.sel, pin = S.pin.indexOf(p.s.id) >= 0;
    if (sel) g += '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="10" fill="none" stroke="#efefef" stroke-width="2"/>';
    g += marker(SHAPE[p.s.input], x, y, GRADE[p.s.grade].c, 11);
    var tp = spellTip(p.s, [[esc(cx.ko), valText(cx, p.s, p.r)], [esc(cy.ko), valText(cy, p.s, p.r)]].concat(cx.k === 'V' || cy.k === 'V' ? [] : [['종합 V', fmt(p.r.V, 2)]]), p.s.grade === 'base' ? p.r.level : 0);
    g += '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="11" fill="transparent" data-id="' + p.s.id + '"' + tipAttr(tp) + '/>';
    if (sel || pin) {
      var right = x < W - 120, lx = right ? x + 12 : x - 12;
      labels += txt(lx, y - 8, esc(p.s.ko), 'lbl halo', right ? 'start' : 'end', sel ? ' font-weight="700"' : '');
    }
  });
  g += labels + '</svg>';
  box.innerHTML = g;
  var notes = [];
  notes.push('점 ' + pts.length + '개' + (drop ? ' · 값이 없거나' + (S.lx || S.ly ? ' 0 이하(로그 축)인' : '') + ' ' + drop + '개 제외' : '') + '. 점에 마우스를 올리면 이름과 값, 누르면 상세.');
  if (ux) notes.push('≈ 편차 큼: 이 두 지표 중 하나가 시드 간 편차 35% 초과인 점 ' + ux + '개 (툴팁에 ≈ 표시).');
  $('#sc-note').textContent = notes.join(' ');
}

// ---- ranked bars
function renderBars(L) {
  var c = CB[S.bm], box = $('#barsbox'), W = Math.max(360, box.clientWidth - 4);
  var all = SP.map(function (s) { return { s: s, r: recOf(s) }; });
  var gmed = {}; GRADES.forEach(function (gk) { gmed[gk] = median(all.filter(function (o) { return o.s.grade === gk; }).map(function (o) { return c.get(o.s, o.r); })); });
  var it = L.map(function (o) { return { o: o, v: c.get(o.s, o.r) }; });
  var none = it.filter(function (x) { return !isNum(x.v); }).length;
  it = it.filter(function (x) { return isNum(x.v); }).sort(function (a, b) { return b.v - a.v; });
  var view = S.bv === 'top' ? it.slice(0, 15) : S.bv === 'bottom' ? it.slice(-15) : it;
  $('#bar-title').textContent = '순위 막대 — ' + c.ko + (S.bv === 'top' ? ' 상위 15' : S.bv === 'bottom' ? ' 하위 15' : '');
  $('#bar-legend').innerHTML = gradeLegend('<span><svg width="6" height="14"><rect x="2" y="0" width="2" height="14" fill="#efefef"/></svg>등급 중앙값 (65종 전체, 현재 레벨)</span>');
  var sc = c.pct ? 100 : 1;
  var items = view.map(function (x) {
    var s = x.o.s, r = x.o.r;
    return { label: s.ko + (s.grade === 'base' ? ' Lv' + r.level : ''), v: x.v * sc, vt: c.pct ? fmtPct(x.v) : fmt(x.v, c.dec) + (c.u && r.u[c.u] ? ' ≈' : ''), color: GRADE[s.grade].c,
      tick: isNum(gmed[s.grade]) ? gmed[s.grade] * sc : null, id: s.id, sel: s.id === S.sel, bold: s.id === S.sel,
      tip: spellTip(s, [[esc(c.ko), valText(c, s, r)], [GRADE[s.grade].ko + ' 중앙값', c.pct ? fmtPct(gmed[s.grade]) : fmt(gmed[s.grade], c.dec)]].concat(c.k === 'V' ? [] : [['종합 V', fmt(r.V, 2)]]), s.grade === 'base' ? r.level : 0) };
  });
  box.innerHTML = items.length ? hbars(items, W, { dec: c.dec, pct: c.pct, labW: 150 }) : '<div class="empty">표시할 값이 없습니다.</div>';
  $('#bar-note').textContent = '막대 ' + items.length + '개' + (none ? ' · 값이 없는 ' + none + '개 제외 (예: 보스 값은 최종 레벨에서만, 성장 배율은 진화·융합만)' : '') + (S.bv === 'all' && items.length > 26 ? ' · 목록은 스크롤됩니다.' : '');
}

// ---- level curves (small multiples, base spells)
function renderCurves(L) {
  var c = CB[S.cm], box = $('#curves');
  $('#cv-title').textContent = '레벨 성장 곡선 — ' + c.ko + ' (Lv1–5)';
  var bases = L.filter(function (o) { return o.s.grade === 'base'; }).map(function (o) { return o.s; });
  bases.sort(function (a, b) { return ELS.indexOf(a.elements[0]) - ELS.indexOf(b.elements[0]); });
  if (!bases.length) { box.style.gridTemplateColumns = '1fr'; box.innerHTML = '<div class="empty">필터에 기본 마법이 없습니다.</div>'; return; }
  var W = box.clientWidth || 1000, cols = Math.max(2, Math.min(5, Math.floor(W / 230))), gap = 10;
  box.style.gridTemplateColumns = 'repeat(' + cols + ', 1fr)';
  var pw = Math.floor((W - gap * (cols - 1)) / cols) - 18, ph = 150, m = { l: 46, r: 10, t: 10, b: 24 };
  var gmax = 0; bases.forEach(function (s) { s.lv.forEach(function (r) { var v = c.get(s, r); if (isNum(v)) gmax = Math.max(gmax, v); }); });
  var h = '';
  bases.forEach(function (s) {
    var vals = s.lv.map(function (r) { return c.get(s, r); });
    var mx = S.cs ? gmax : Math.max.apply(null, vals.filter(isNum).concat([0]));
    var ay = linAxis(0, mx || 1, ph - m.b, m.t, 3, true);
    var ax = function (l) { return m.l + (l - 1) / 4 * (pw - m.l - m.r); };
    var g = svgOpen(pw, ph);
    ay.ticks.forEach(function (t) { var y = ay.f(t); g += line(m.l, y, pw - m.r, y, t === 0 ? '#474747' : '#303030', 1); g += txt(m.l - 5, y + 4, tickTxt(ay, t), 'tick', 'end'); });
    for (var l = 1; l <= 5; l++) g += txt(ax(l), ph - 6, 'Lv' + l, 'tick', 'middle');
    var d = '', any = false;
    vals.forEach(function (v, i) { if (!isNum(v)) return; d += (any ? 'L' : 'M') + ax(i + 1).toFixed(1) + ',' + ay.f(v).toFixed(1); any = true; });
    g += '<path d="' + d + '" fill="none" stroke="' + GRADE.base.c + '" stroke-width="2" stroke-linejoin="round"/>';
    vals.forEach(function (v, i) {
      if (!isNum(v)) return;
      var r = s.lv[i], x = ax(i + 1), y = ay.f(v);
      g += marker('circle', x, y, i + 1 === S.lv ? '#efefef' : GRADE.base.c, 9);
      g += '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="11" fill="transparent" data-id="' + s.id + '"' + tipAttr(spellTip(s, [[esc(c.ko), valText(c, s, r)], ['종합 V', fmt(r.V, 2)], ['초당 피해', fmt(r.hps, 0)], ['시전당 피해', fmt(r.dpc, 0)], ['마나당 피해', fmt(r.hpm, 1)]], r.level)) + '/>';
    });
    g += '</svg>';
    var v1 = vals[0], v5 = vals[vals.length - 1];
    var growth = isNum(v1) && isNum(v5) && v1 > 0 ? 'Lv1→5 ×' + fmt(v5 / v1, 1) : '';
    h += '<div class="panel' + (S.sel === s.id ? ' sel' : '') + '"><div class="pt"><span><b>' + esc(s.ko) + '</b> ' + s.elements.map(elChip).join('') + '</span><span class="muted">' + growth + '</span></div>' + g + '</div>';
  });
  box.innerHTML = h;
}

// ---- growth chain (selected spell)
var CHAIN_METRICS = ['V', 'D', 'T', 'hps', 'kps', 'hpm', 'bossDps'];
var FUS_METRICS = ['V', 'D', 'C', 'T', 'hps', 'kps'];
function metricOfSpell(id, k) { var s = BY[id]; if (!s) return NaN; var r = lastRec(s); return CB[k].get(s, r); }
function chainItems(id, k, W) {
  var s = BY[id]; if (!s) return null;
  var c = CB[k], items = [], tg = D.targets;
  var mk = function (sid, label, band) {
    var sp = BY[sid], r = lastRec(sp), v = c.get(sp, r);
    return { label: label, v: v, vt: fmt(v, c.dec), color: GRADE[sp.grade].c, id: sid, sel: sid === id, bold: sid === id, band: band,
      tip: spellTip(sp, [[esc(c.ko), valText(c, sp, r)]].concat(band ? [['목표 구간', fmt(band[0], c.dec) + (band[1] == null ? ' 이상' : '–' + fmt(band[1], c.dec))]] : []), sp.grade === 'base' ? r.level : 0) };
  };
  var scaleBand = function (ref, b) { return isNum(ref) && ref > 0 ? [ref * b[0], b[1] == null ? null : ref * b[1]] : null; };
  var line1 = function (base) {
    var evo = BY[base].evolvesTo;
    items.push(mk(base, BY[base].ko + ' Lv5'));
    if (evo) items.push(mk(evo, BY[evo].ko, scaleBand(metricOfSpell(base, k), tg.evo)));
    return evo;
  };
  if (s.grade === 'fus') {
    var f = s.fus;
    line1(f.baseA); line1(f.baseB);
    var ref = Math.max(f.evoA ? metricOfSpell(f.evoA, k) : -Infinity, f.evoB ? metricOfSpell(f.evoB, k) : -Infinity);
    items.push(mk(id, s.ko, scaleBand(ref, tg.a)));
  } else {
    var base = s.grade === 'base' ? id : s.evoFrom;
    var evo = line1(base);
    var bs = BY[base], fl = bs.fusionsIn.slice();
    var refE = evo ? metricOfSpell(evo, k) : NaN;
    fl.sort(function (a, b) { var x = metricOfSpell(a, k), y = metricOfSpell(b, k); return (isNum(y) ? y : -1e9) - (isNum(x) ? x : -1e9); });
    fl.forEach(function (fid) {
      var F = BY[fid].fus, o = F.baseA === base ? F.evoB : F.evoA;
      var r2 = Math.max(refE, o ? metricOfSpell(o, k) : -Infinity);
      items.push(mk(fid, BY[fid].ko, scaleBand(r2, tg.a)));
    });
  }
  return items;
}
function chainHtml(id, k, W) {
  var items = chainItems(id, k, W);
  if (!items) return '<div class="empty">마법을 고르세요.</div>';
  var c = CB[k];
  var html = '<div class="legend">' + gradeLegend('<span><svg width="18" height="12"><rect x="0.5" y="0.5" width="17" height="11" fill="rgba(255,255,255,0.10)" stroke="#9c9c9c" stroke-dasharray="3 3"/></svg>목표 구간: 진화 = 기본 Lv5 × 1.6–1.9 · 융합 = 더 강한 재료 진화 × 1.4 이상</span>') + '</div>';
  html += hbars(items, W, { dec: c.dec, labW: 150 });
  if (k !== 'V') html += '<div class="note">목표 배율은 종합 V로 정의되어 있습니다. ' + esc(c.ko) + '에서는 같은 배율을 참고로만 그렸습니다.</div>';
  return html;
}
function renderChain() {
  var id = S.sel || 'fireball', box = $('#chain');
  $('#ch-title').textContent = '성장 사슬 — ' + nameOf(id) + ' · ' + CB[S.chm].ko;
  box.innerHTML = chainHtml(id, S.chm, Math.max(340, box.clientWidth));
}

// ---- fusion vs its ingredients
function fusionHtml(fid, k, W) {
  var s = BY[fid]; if (!s || !s.fus) return '<div class="empty">융합 마법을 고르세요.</div>';
  var f = s.fus, c = CB[k], items = [];
  var sp = function (id, label) { if (!id) return; var x = BY[id], r = lastRec(x), v = c.get(x, r); items.push({ label: label, v: v, vt: fmt(v, c.dec), color: GRADE[x.grade].c, id: id, tip: spellTip(x, [[esc(c.ko), valText(c, x, r)]], x.grade === 'base' ? r.level : 0) }); };
  var bd = function (b, label, color, what) { if (!b) { items.push({ label: label, v: NaN }); return; } var v = b[k]; items.push({ label: label, v: v, vt: fmt(v, c.dec), color: color, tip: '<div class="tt">' + label + '</div><div class="muted">' + what + ': ' + b.ids.map(nameOf).join(' + ') + ' (한 마나 예산, 서로 반응)</div>' + tipTable([[esc(c.ko), fmt(v, c.dec)]]) }); };
  sp(f.baseA, BY[f.baseA].ko + ' Lv5'); sp(f.baseB, BY[f.baseB].ko + ' Lv5');
  bd(f.basePair, '두 Lv5 함께', GRADE.base.c, '함께 든 빌드');
  sp(f.evoA, f.evoA ? BY[f.evoA].ko : ''); sp(f.evoB, f.evoB ? BY[f.evoB].ko : '');
  bd(f.evoPair, '두 진화 함께', GRADE.evo.c, '함께 든 빌드');
  sp(fid, s.ko);
  items[items.length - 1].bold = true;
  var html = '<div class="legend">' + gradeLegend('<span class="muted">“함께” = 두 마법을 동시에 들고 한 마나 예산으로 측정한 빌드</span>') + '</div>';
  html += hbars(items, W, { dec: c.dec, labW: 150 });
  var R = [['a', '÷ 더 강한 진화', D.targets.a, f.best ? '(' + nameOf(f.best) + ')' : ''], ['b', '÷ 두 Lv5 함께', D.targets.b, ''], ['c', '÷ 두 진화 함께', D.targets.c, ''], ['d', '÷ 융합 중앙값', D.targets.d, '']];
  html += '<div class="ratios">' + R.map(function (x) { var q = f[x[0]]; return '<div class="ratio"><b>' + x[0] + '</b> ' + x[1] + ' <span class="muted">' + x[3] + '</span> <span class="rv">' + fmt(q.x, 2) + '</span><span class="muted">목표 ' + bandTxt(x[2]) + '</span> ' + badge(q.st) + '</div>'; }).join('') + '</div>';
  html += '<div class="note">네 배율은 모두 종합 V 기준입니다 (위 막대의 지표와 상관없이).</div>';
  return html;
}
function renderFusion() {
  var fid = S.fu || (S.sel && BY[S.sel].fus ? S.sel : S.sel && BY[S.sel].fusionsIn && BY[S.sel].fusionsIn[0]) || SP.filter(function (s) { return s.fus; })[0].id;
  if (!BY[fid] || !BY[fid].fus) fid = SP.filter(function (s) { return s.fus; })[0].id;
  $('#fu').value = fid;
  $('#fu-title').textContent = '융합 대 재료 — ' + nameOf(fid) + ' · ' + CB[S.fm].ko;
  var box = $('#fusion');
  box.innerHTML = fusionHtml(fid, S.fm, Math.max(340, box.clientWidth));
}

// ---- target overview
function renderTargets(L) {
  var ids = {}; L.forEach(function (o) { ids[o.s.id] = 1; });
  var evos = SP.filter(function (s) { return s.evo && ids[s.id]; }), fus = SP.filter(function (s) { return s.fus && ids[s.id]; });
  var allE = SP.filter(function (s) { return s.evo; }).length, allF = SP.filter(function (s) { return s.fus; }).length;
  var cnt = function (arr, f) { return arr.filter(f).length; };
  var strips = [
    { k: 'evo', ko: '진화 ÷ 기본 Lv5', band: D.targets.evo, items: evos.map(function (s) { return { s: s, x: s.evo.ratio, st: s.evo.st }; }) },
    { k: 'a', ko: 'a 융합 ÷ 더 강한 진화', band: D.targets.a, items: fus.map(function (s) { return { s: s, x: s.fus.a.x, st: s.fus.a.st }; }) },
    { k: 'b', ko: 'b 융합 ÷ 두 Lv5 함께', band: D.targets.b, items: fus.map(function (s) { return { s: s, x: s.fus.b.x, st: s.fus.b.st }; }) },
    { k: 'c', ko: 'c 융합 ÷ 두 진화 함께', band: D.targets.c, items: fus.map(function (s) { return { s: s, x: s.fus.c.x, st: s.fus.c.st }; }) },
    { k: 'd', ko: 'd 융합 ÷ 융합 중앙값', band: D.targets.d, items: fus.map(function (s) { return { s: s, x: s.fus.d.x, st: s.fus.d.st }; }) }];
  var h = '<div class="tiles">';
  strips.forEach(function (S2) {
    var n = S2.items.length, ok = cnt(S2.items, function (i) { return i.st === 'ok'; }), lo = cnt(S2.items, function (i) { return i.st === 'low'; }), hi = cnt(S2.items, function (i) { return i.st === 'high'; });
    h += '<div class="tile"><div class="k">' + S2.ko + ' <span class="muted">목표 ' + bandTxt(S2.band) + '</span></div><div class="v">' + ok + ' <small>/ ' + n + (n !== (S2.k === 'evo' ? allE : allF) ? ' (필터)' : '') + '</small></div>' +
      '<div><span class="badge ok">✓ 달성 ' + ok + '</span> <span class="badge bad">▼ 미달 ' + lo + '</span>' + (S2.band[1] != null ? ' <span class="badge warn">▲ 초과 ' + hi + '</span>' : '') + '</div></div>';
  });
  h += '</div>';
  var box = $('#targets'), W = Math.max(500, box.clientWidth || 1000), labW = 190, R = 4.5, MAXL = 5;
  var xs = []; strips.forEach(function (S2) { S2.items.forEach(function (i) { if (isNum(i.x)) xs.push(i.x); }); xs.push(S2.band[0]); if (S2.band[1] != null) xs.push(S2.band[1]); });
  var ax = linAxis(0, Math.max.apply(null, xs.concat([2])), labW, W - 20, Math.floor((W - labW) / 80), true);
  var rowsH = [], lanesAll = [];
  // compact beeswarm: lanes alternate above / below the strip centre (0, +1, −1, +2, −2); beyond that dots overlap
  var laneOff = [0, 1, -1, 2, -2];
  strips.forEach(function (S2) {
    var pts = S2.items.filter(function (i) { return isNum(i.x); }).map(function (i) { return { i: i, x: ax.f(i.x) }; }).sort(function (a, b) { return a.x - b.x; });
    var lanes = [], used = 0;
    pts.forEach(function (p) {
      for (var l = 0; l < MAXL; l++) { if (lanes[l] == null || p.x - lanes[l] >= R * 2 + 1) { lanes[l] = p.x; p.lane = laneOff[l]; used = Math.max(used, l); return; } }
      var best = 0; for (var k = 1; k < MAXL; k++) if (lanes[k] < lanes[best]) best = k;
      lanes[best] = p.x; p.lane = laneOff[best]; used = MAXL - 1;
    });
    var half = used >= 3 ? 2 : used >= 1 ? 1 : 0;
    lanesAll.push(pts); rowsH.push(Math.max(26, (half * 2 + 1) * (R * 2 + 1) + 10));
  });
  var H = 24 + rowsH.reduce(function (a, b) { return a + b; }, 0) + 4, g = svgOpen(W, H), y0 = 24;
  ax.ticks.forEach(function (t) { var x = ax.f(t); g += line(x, 18, x, H - 2, t === 0 ? '#474747' : '#303030', 1); g += txt(x, 13, '×' + tickTxt(ax, t), 'tick', 'middle'); });
  strips.forEach(function (S2, k) {
    var rh = rowsH[k], b0 = ax.f(S2.band[0]), b1 = ax.f(S2.band[1] == null ? ax.hi : S2.band[1]);
    g += '<rect x="' + b0.toFixed(1) + '" y="' + (y0 + 2) + '" width="' + (b1 - b0).toFixed(1) + '" height="' + (rh - 4) + '" fill="rgba(255,255,255,0.10)" stroke="#9c9c9c" stroke-dasharray="3 3"/>';
    g += txt(labW - 10, y0 + rh / 2 + 4, esc(S2.ko), 'lbl', 'end');
    g += line(labW, y0 + rh, W - 20, y0 + rh, '#303030', 1);
    lanesAll[k].forEach(function (p) {
      var cy = y0 + rh / 2 + p.lane * (R * 2 + 1), s = p.i.s;
      g += marker('circle', p.x, cy, GRADE[s.grade].c, R * 2) + (s.id === S.sel ? '<circle cx="' + p.x.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="' + (R + 3) + '" fill="none" stroke="#efefef" stroke-width="2"/>' : '');
      var b = st(p.i.st);
      g += '<circle cx="' + p.x.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="9" fill="transparent" data-id="' + s.id + '"' + tipAttr(spellTip(s, [[esc(S2.ko), '×' + fmt(p.i.x, 2)], ['목표', bandTxt(S2.band)], ['판정', '<span class="badge ' + b.cls + '">' + b.txt + '</span>']])) + '/>';
    });
    y0 += rh;
  });
  g += '</svg>';
  h += '<div class="legend"><span><i class="sw" style="background:' + GRADE.evo.c + '"></i>진화</span><span><i class="sw" style="background:' + GRADE.fus.c + '"></i>융합</span><span><svg width="18" height="12"><rect x="0.5" y="0.5" width="17" height="11" fill="rgba(255,255,255,0.10)" stroke="#9c9c9c" stroke-dasharray="3 3"/></svg>목표 구간</span><span class="muted">점에 마우스를 올리면 이름, 누르면 상세. 배율은 모두 종합 V 기준.</span></div>';
  box.innerHTML = h + g;
}

// ---- compare (pinned)
function renderCompare() {
  var box = $('#compare');
  if (!S.pin.length) { box.innerHTML = '<div class="empty">표의 왼쪽 상자를 체크하면 여기에 최대 4개까지 나란히 비교합니다.</div>'; return; }
  var ps = S.pin.map(function (id) { var s = BY[id]; return { s: s, r: recOf(s) }; });
  var h = '<div style="overflow-x:auto"><table class="mini cmp"><thead><tr><th>지표</th>' + ps.map(function (o) { return '<th style="text-align:right"><span class="nm" style="color:var(--tx)">' + esc(o.s.ko) + '</span>' + (o.s.grade === 'base' ? ' <span class="lvb">Lv' + o.r.level + '</span>' : '') + ' <button class="btn" data-unpin="' + o.s.id + '" title="비교에서 빼기">×</button></th>'; }).join('') + '</tr></thead><tbody>';
  COLS.forEach(function (c) {
    var vals = ps.map(function (o) { return c.get(o.s, o.r); });
    var best = null;
    if (c.num && c.better && ps.length > 1) {
      var fin = vals.filter(isNum);
      if (fin.length > 1) best = c.better === 'lo' ? Math.min.apply(null, fin) : Math.max.apply(null, fin);
    }
    h += '<tr><td title="' + esc(c.desc || '') + '">' + c.ko + '</td>' + ps.map(function (o, i) {
      var isB = best != null && vals[i] === best;
      return '<td class="num' + (isB ? ' best' : '') + '">' + valText(c, o.s, o.r) + '</td>';
    }).join('') + '</tr>';
  });
  h += '</tbody></table></div><div class="note">★ = 그 행에서 가장 좋은 값 (마나·재사용 대기·초당 마나는 낮을수록 좋음). 비율·배율 행은 좋고 나쁨이 없어 표시하지 않습니다.</div>';
  box.innerHTML = h;
}
$('#compare').addEventListener('click', function (ev) { var b = ev.target.closest('[data-unpin]'); if (b) togglePin(b.getAttribute('data-unpin')); });
function togglePin(id) {
  var i = S.pin.indexOf(id);
  if (i >= 0) S.pin.splice(i, 1); else if (S.pin.length < 4) S.pin.push(id);
  update();
}

// ---- detail drawer
function kvList(pairs) { return '<div class="kv">' + pairs.map(function (p) { return '<div>' + p[0] + '</div><div class="num">' + p[1] + '</div>'; }).join('') + '</div>'; }
function renderDetail() {
  var dr = $('#drawer');
  if (!S.dp || !S.sel || !BY[S.sel]) { dr.classList.remove('open'); dr.innerHTML = ''; return; }
  var s = BY[S.sel], r = recOf(s), W = Math.min(560, innerWidth - 40) - 36;
  var h = '<div class="dtop"><h2 style="font-size:18px;margin:0">' + esc(s.ko) + ' <span class="idt">' + s.id + '</span></h2><button class="btn" id="dclose" title="닫기 (Esc)">닫기 ×</button></div>';
  h += '<div>' + gradeChip(s.grade) + INPUT[s.input] + ' · ' + s.elements.map(elChip).join('') + (s.grade === 'base' ? ' · <b>Lv' + r.level + '</b> 기준' : '') + '</div>';
  var pinned = S.pin.indexOf(s.id) >= 0;
  h += '<div style="margin:6px 0">' + flagsHtml(s, r) + ' <button class="btn" id="dpin"' + (!pinned && S.pin.length >= 4 ? ' disabled' : '') + '>' + (pinned ? '비교에서 빼기' : '비교에 고정') + '</button></div>';
  if (s.evo) h += '<div class="ratio" style="display:inline-block">진화 ÷ ' + esc(nameOf(s.evo.base)) + ' Lv5 <span class="rv">' + fmt(s.evo.ratio, 2) + '</span><span class="muted">목표 1.6–1.9</span> ' + badge(s.evo.st) + '</div>';
  // every measured value, by group
  GROUPS.forEach(function (gr) {
    var cs = COLS.filter(function (c) { return c.grp === gr.k && c.num; });
    if (!cs.length) return;
    if (gr.k === 'goal' && !s.evo && !s.fus) return;
    h += '<h3>' + gr.ko + '</h3>' + kvList(cs.filter(function (c) { return isNum(c.get(s, r)) || gr.k !== 'goal'; }).map(function (c) { return ['<span title="' + esc(c.desc || '') + '">' + c.ko + '</span>', valText(c, s, r)]; }));
  });
  var rk = Object.keys(r.rxKinds || {}).filter(function (k) { return r.rxKinds[k] > 0; });
  h += '<h3>추가 측정값</h3>' + kvList([
    ['시전 횟수 (30초, 마나 무제한)', fmt(r.casts, 1)], ['실제 시전당 마나', fmt(r.manaPerCast, 1)], ['초당 마나 (마나 무제한)', fmt(r.mpsU, 1)],
    ['100 마나당 처치', fmt(r.kpm, 1)], ['마나당 둔화', fmt(r.slowPm, 2)], ['혼자일 때 반응 비중', fmtPct(r.rxSolo)],
    ['V 그룹 중앙값', fmt(r.gMed, 2)], ['시전당 피해 (레벨 표 항목 키)', r.dpcKey ? '<span class="idt">' + esc(r.dpcKey) + '</span>' : '—'],
    ['보조 파트너', r.partner ? esc(nameOf(r.partner)) + ' <span class="muted">(' + esc(r.partnerWhy || '') + ')</span>' : '—'],
    ['예산 모드 반응 (초당 횟수)', rk.length ? rk.map(function (k) { return esc(rxName(k)) + ' ' + fmt(r.rxKinds[k], 2); }).join(', ') : '—']]);
  h += '<h3>원소 반응</h3>' + kvList([
    ['묻히는 상태로 일으킬 수 있는 반응', s.primes.length ? s.primes.map(function (x) { return esc(x.ko) + ' <span class="muted">(' + esc(x.how) + ')</span>'; }).join('<br>') : '없음'],
    ['이 마법이 터뜨리는 반응', s.detonates.length ? s.detonates.map(function (x) { return esc(x.ko) + ' <span class="muted">(' + esc(x.how) + ')</span>'; }).join('<br>') : '없음']]);
  if (s.grade === 'base') {
    h += '<h3>레벨 표</h3><table class="mini"><thead><tr><th>레벨</th><th>종합 V</th><th>초당 피해</th><th>마나당 피해</th><th>시전당 피해</th><th>재사용</th><th>마나</th><th>기준 초당 피해</th><th>표시</th></tr></thead><tbody>';
    s.lv.forEach(function (x) {
      h += '<tr' + (x.level === r.level ? ' class="cur"' : '') + '><td>Lv' + x.level + '</td><td class="num">' + fmt(x.V, 2) + '</td><td class="num">' + fmt(x.hps, 0) + (x.u.hps ? '≈' : '') + '</td><td class="num">' + fmt(x.hpm, 1) + (x.u.hpm ? '≈' : '') + '</td><td class="num">' + fmt(x.dpc, 0) + '</td><td class="num">' + fmt(x.cd, 2) + '</td><td class="num">' + fmt(x.mana, 1) + (x.manaPerSec ? '/초' : '') + '</td><td class="num">' + fmt(x.dpsRef, 0) + '</td><td>' + (x.flag || '') + '</td></tr>';
    });
    h += '</tbody></table>';
  }
  h += '<h3>성장 사슬 <span class="muted">(지표: ' + CB[S.chm].ko + ')</span></h3>' + chainHtml(s.id, S.chm, W);
  if (s.fus) h += '<h3>융합 대 재료 <span class="muted">(지표: ' + CB[S.fm].ko + ')</span></h3>' + fusionHtml(s.id, S.fm, W);
  dr.innerHTML = h; dr.classList.add('open');
  $('#dclose').onclick = function () { S.dp = 0; update(); };
  $('#dpin').onclick = function () { togglePin(s.id); };
}
var RXKO = {}; SP.forEach(function (s) { s.primes.concat(s.detonates).forEach(function (x) { RXKO[x.id] = x.ko; }); });
function rxName(k) { return RXKO[k] || k; }
document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && S.dp) { S.dp = 0; update(); } });

// ---- selection
function select(id, fromChart) {
  if (!BY[id]) return;
  S.sel = id; S.dp = 1;
  if (BY[id].fus) S.fu = id;
  $('#chs').value = id;
  update();
  var tr = document.querySelector('tr[data-row="' + id + '"]'), w = $('#tblwrap');
  if (tr && w) {
    var top = tr.offsetTop - w.querySelector('thead').offsetHeight;
    if (top < w.scrollTop || tr.offsetTop + tr.offsetHeight > w.scrollTop + w.clientHeight) w.scrollTop = Math.max(0, top - 40);
  }
}

// ---- controls
function fillSelect(sel, list, cur) { sel.innerHTML = list.map(function (c) { return '<option value="' + c.k + '"' + (c.k === cur ? ' selected' : '') + '>' + esc(c.ko) + '</option>'; }).join(''); }
function initControls() {
  fillSelect($('#sx'), AXES, S.sx); fillSelect($('#sy'), AXES, S.sy); fillSelect($('#bm'), AXES, S.bm);
  fillSelect($('#chm'), CHAIN_METRICS.map(function (k) { return CB[k]; }), S.chm);
  fillSelect($('#fm'), FUS_METRICS.map(function (k) { return CB[k]; }), S.fm);
  var byName = SP.slice().sort(function (a, b) { return GRADES.indexOf(a.grade) - GRADES.indexOf(b.grade) || (a.ko < b.ko ? -1 : 1); });
  $('#chs').innerHTML = GRADES.map(function (g) { return '<optgroup label="' + GRADE[g].ko + '">' + byName.filter(function (s) { return s.grade === g; }).map(function (s) { return '<option value="' + s.id + '">' + esc(s.ko) + '</option>'; }).join('') + '</optgroup>'; }).join('');
  $('#chs').value = S.sel || 'fireball';
  $('#fu').innerHTML = byName.filter(function (s) { return s.fus; }).map(function (s) { return '<option value="' + s.id + '">' + esc(s.ko) + ' (' + esc(nameOf(s.fus.baseA)) + ' + ' + esc(nameOf(s.fus.baseB)) + ')</option>'; }).join('');
  $('#med').value = S.med; $('#bv').value = S.bv; $('#cm').value = S.cm;
  var bind = function (id, key) { $('#' + id).addEventListener('change', function () { S[key] = this.value; update(); }); };
  bind('sx', 'sx'); bind('sy', 'sy'); bind('med', 'med'); bind('bm', 'bm'); bind('bv', 'bv'); bind('cm', 'cm'); bind('chm', 'chm'); bind('fm', 'fm'); bind('fu', 'fu');
  $('#chs').addEventListener('change', function () { S.sel = this.value; if (BY[S.sel].fus) S.fu = S.sel; update(); });
  var tog = function (id, key) { $('#' + id).addEventListener('click', function () { S[key] = S[key] ? 0 : 1; update(); }); };
  tog('lx', 'lx'); tog('ly', 'ly'); tog('cs', 'cs');
}
function syncToggles() { $('#lx').classList.toggle('on', !!S.lx); $('#ly').classList.toggle('on', !!S.ly); $('#cs').classList.toggle('on', !!S.cs); $('#chs').value = S.sel || 'fireball'; }

// ---- reading guide
function pad(n) { return (n < 10 ? '0' : '') + n; }
function fmtDate(iso) { var d = new Date(iso); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); }
function renderHow() {
  $('#dates').textContent = '측정 데이터 ' + fmtDate(D.dataAt) + ' · 리포트 생성 ' + fmtDate(D.generatedAt);
  var b = D.bossMed;
  $('#howbody').innerHTML = '<ul>' +
    '<li><b>모든 숫자는 봇 측정값</b>입니다. 사람이 실제로 플레이한 기록이 아니라, 같은 조건으로 마법 하나씩(또는 정해진 짝)을 자동으로 쏘게 해서 잰 값입니다.</li>' +
    '<li><b>측정 장면</b>: 재의 순례자(레벨 10)가 반지름 9 m 원을 따라 계속 도망치고(카이팅), <b>5분 시점 능력치</b>의 잡몹·중간 몹 무리가 15 m 밖에서 걸어옵니다. 무리는 계속 채워지고(기본 10마리, S = 4마리, L = 20마리), 적 체력은 ×24로 늘려 무리가 바닥나지 않게 했습니다. 시드 3개의 중앙값을 씁니다.</li>' +
    '<li><b>예산 모드</b>(판정의 기준): 마나 100에서 시작해 기본 재생과 반응 환급만으로 45초. 초당 피해·초당 처치·무력화·둔화·초당 마나·종합 점수는 이 모드 값입니다. 마나당 피해·효율 S/L/정지·정예 값은 <b>마나 무제한</b>으로 따로 잰 효율입니다.</li>' +
    '<li><b>종합 V = 0.55 × D + 0.20 × min(3, C) + 0.25 × T</b>. D = 초당 피해, C = 무력화 + 0.5 × 둔화, T = 화염구 / 연쇄 번개와 함께 들었을 때 팀 전체 초당 피해. 셋 다 <b>Lv5 기본 마법의 중앙값으로 나눈 값</b>이라 1.0 = 평범한 Lv5 기본 마법입니다.</li>' +
    '<li><b>≈</b> = 시드 사이 편차가 35%를 넘는 칸(믿기 어려움). <b>▲ / ▼</b> = 같은 방식·등급·레벨대 그룹 V 중앙값의 1.8배 초과 / 1.8분의 1 미만. <b>⚖</b> = 실전 체력 경기장과 V가 1.5배 넘게 다름.</li>' +
    '<li><b>보스</b>: 실제 보스를 제자리에 묶고 패턴을 끈 채 7 m 거리에서 ' + D.bossSeconds + '초, 마나 무제한, 최종 레벨로 측정(단독 / 2초마다 잡몹 하나 동반). 두 값 중 큰 쪽이 같은 등급 중앙값(기본 ' + fmt(b.base, 0) + ' · 진화 ' + fmt(b.evo, 0) + ' · 융합 ' + fmt(b.fus, 0) + ')의 50% 미만이면 <span class="badge warn">⚠ 보스에 약함</span>.</li>' +
    '<li><b>성장 목표</b>(모두 V 기준): 진화 ÷ 자기 기본 Lv5 = 1.6–1.9. 융합은 a ÷ 더 강한 재료 진화 ≥ 1.4 · b ÷ 두 재료 Lv5를 함께 든 빌드 1.5–1.8 · c ÷ 두 진화를 함께 든 빌드 0.9–1.1 · d ÷ 융합 45종 중앙값 0.8–1.3. <span class="badge ok">✓ 달성</span> <span class="badge bad">▼ 미달</span> <span class="badge warn">▲ 초과</span></li>' +
    '<li><b>데이터 날짜</b>: 측정 ' + fmtDate(D.dataAt) + ' (측정 ' + D.measurements + '건 + 빌드 ' + D.builds + '건). 시전당 피해·재사용 대기·마나·기준 초당 피해(카드 수치)와 보스 값은 리포트를 만들 때의 게임 코드로 계산했습니다. 측정 뒤에 바뀐 규칙은 반영되지 않았을 수 있습니다.</li>' +
    '</ul>';
}

// ---- render loop
function update() { saveState(); renderAll(); }
function renderAll() {
  TIPS = [];
  var L = listNow();
  $('#count').innerHTML = '<b>' + L.length + '</b> / ' + TOTAL;
  renderLevelSwitch(); syncToggles();
  renderTable(L); renderTargets(L); renderCompare(); renderScatter(L); renderBars(L); renderCurves(L); renderChain(); renderFusion(); renderDetail();
}
var rt = 0;
window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(renderAll, 120); });
window.addEventListener('hashchange', function () { loadState(); renderFilters(); initControls(); renderAll(); });
loadState(); renderHow(); renderFilters(); initControls(); renderAll();
window.__report = { state: S, list: listNow, csv: function () { return toCsv(listNow()); } };
})();
</script>
</body>
</html>
`;

main();
