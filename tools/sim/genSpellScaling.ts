// Generates src/data/spells/scaling.ts from the spell behaviour SOURCES (src/sim/spells/behaviours/*.ts), so the stat
// rows the level-up cards show (src/sim/statRows.ts) use exactly the modifier each behaviour applies to each level
// param — no hand-kept table that can drift. tests/statRows.test.ts regenerates it in memory and fails when the
// committed file is stale: after editing a behaviour run
//   npx tsx tools/sim/genSpellScaling.ts
//
// What is detected, per behaviour (keyed by its SpellBehaviour `kind`):
// - `<operand with p.K> * CAST.area`      → K scales with area      (`* Math.sqrt(CAST.area)` → areaSqrt)
//   `… * CAST.dur` → dur · `… * CAST.speed` → speed
//   the operand is the whole multiplicative chain left of the CAST term (`(p.width ?? 18) * 0.5 * s * CAST.area` → width;
//   every p.K in it, so `(great ? p.greatR : p.radius) * CAST.area` → greatR and radius);
//   aliases are followed: `f.n[k] = CAST.dur` then `* (f.n[k] || 1)`, and `const size = CAST.area * …` then `* size`
// - `<term with p.K> + CAST.extra | CAST.pierce | CAST.chains` → K gains the flat count (`+ Math.min(N, CAST.extra)` → cap N)
// - `p.K ?? N` → the default the behaviour uses when the level row has no K
// - every `p.K` read at all gets an entry (`{}` = read as is): the stat rows list only params a behaviour reads
// - `dmg: <expr>`, `fxSpec(x, <expr>)`, `slotSpec(x, <expr>)`, `amount = <expr>` → every p.K in <expr> is DAMAGE
//   (scaled by the damage modifiers in combat.ts hitEnemy)
// Numeric constants (`8 * CAST.area`) have no level param and are not reported; weather / time-of-day terms inside the
// operand are not modelled (documented in docs/FX_CONTRACT.md §9.3).
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SPELLS } from '../../src/data/spells/index';

export type ScaleMod = 'area' | 'areaSqrt' | 'dur' | 'speed' | 'extra' | 'pierce' | 'chains';
export interface ParamScale { mod?: ScaleMod; cap?: number; def?: number; damage?: boolean; from?: string }

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const BEH_DIR = join(ROOT, 'src', 'sim', 'spells', 'behaviours');
const PARKED_DIR = join(ROOT, 'src', 'sim', 'spells', 'parked');
export const SCALING_FILE = join(ROOT, 'src', 'data', 'spells', 'scaling.ts');

function stripComments(s: string): string {
  let out = '', i = 0, q = '';
  while (i < s.length) {
    const c = s[i], d = s[i + 1];
    if (q) { out += c; if (c === '\\') { out += d ?? ''; i += 2; continue; } if (c === q) q = ''; i++; continue; }
    if (c === '"' || c === "'" || c === '`') { q = c; out += c; i++; continue; }
    if (c === '/' && d === '/') { while (i < s.length && s[i] !== '\n') i++; continue; }
    if (c === '/' && d === '*') { i += 2; while (i < s.length && !(s[i] === '*' && s[i + 1] === '/')) i++; i += 2; continue; }
    out += c; i++;
  }
  return out;
}

/** Start index of the term that ends right before `end` (exclusive), skipping trailing spaces. */
function termStart(s: string, end: number): number {
  let i = end - 1;
  while (i >= 0 && s[i] === ' ') i--;
  if (i < 0) return 0;
  if (s[i] === ')') {
    let depth = 0;
    for (; i >= 0; i--) {
      if (s[i] === ')') depth++;
      else if (s[i] === '(') { depth--; if (depth === 0) break; }
    }
    i--;
    while (i >= 0 && /[\w.$?]/.test(s[i])) i--;      // function name before the parenthesis (Math.max(…), weatherMul(…))
    return i + 1;
  }
  while (i >= 0 && /[\w.$?[\]]/.test(s[i])) i--;
  return i + 1;
}
/** The operand chain left of position `opIdx` (the index of the operator). `mul`: continue over `*` and `/`. */
function leftChain(s: string, opIdx: number, mul: boolean): string {
  let end = opIdx, start = termStart(s, end);
  for (;;) {
    if (!mul) break;
    let j = start - 1;
    while (j >= 0 && s[j] === ' ') j--;
    if (j < 0 || (s[j] !== '*' && s[j] !== '/')) break;
    if (s[j - 1] === '*' || s[j - 1] === '/') break;      // ** or comment remnants
    end = j; start = termStart(s, end);
  }
  return s.slice(start, opIdx);
}
/** The expression that starts at `from` and ends at the first `,` / `}` / `;` / unmatched `)` at depth 0. */
function exprFrom(s: string, from: number): string {
  let depth = 0, i = from;
  for (; i < s.length; i++) {
    const c = s[i];
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') { if (depth === 0) break; depth--; }
    else if ((c === ',' || c === ';') && depth === 0) break;
  }
  return s.slice(from, i);
}
/** A level-param read: `p.K`, `p?.K`, `params.K`, `f.params?.K` (the level row is `p` in cast(), `f.params` in fx). */
const PK = String.raw`(?:\bp|\bparams)\??\.(\w+)`;
/** Level-param keys read in `expr`, in order, without duplicates. */
function allKeys(expr: string): string[] {
  const out: string[] = [];
  for (const m of expr.matchAll(new RegExp(PK, 'g'))) if (!out.includes(m[1])) out.push(m[1]);
  return out;
}

/** Keys dealt as damage in a damage expression: a key that MULTIPLIES something (`p.dmg * p.restrike`,
 *  `f.dmg * (p.fork ?? 0.4)`) or is a condition (`p.encaseBonus ? 1.5 : 1`) is a factor, not an amount. */
function damageKeys(expr: string): string[] {
  const out: string[] = [];
  for (const m of expr.matchAll(new RegExp(PK, 'g'))) {
    let i = m.index! - 1;
    while (i >= 0 && (expr[i] === ' ' || expr[i] === '(')) i--;
    if (i >= 0 && (expr[i] === '*' || expr[i] === '/')) continue;
    const rest = expr.slice(m.index! + m[0].length).replace(/^\s*\?\?\s*-?\d+(?:\.\d+)?/, '').replace(/^[\s)]*/, '');
    if (/^(\?(?!\?)|&&|\|\|)/.test(rest)) continue;
    if (!out.includes(m[1])) out.push(m[1]);
  }
  return out;
}

export function scanBehaviour(src: string): { kind: string | null; params: Record<string, ParamScale>; conflicts: string[]; delegates: string[]; registers: string[]; spawns: string[]; heavy: boolean } {
  let s = stripComments(src);
  const kindTok = /SpellBehaviour\s*=\s*\{\s*kind:\s*('(\w+)'|(\w+))/.exec(s);
  const kind = kindTok ? kindTok[2] ?? new RegExp(`const ${kindTok[3]}\\s*=\\s*'(\\w+)'`).exec(s)?.[1] ?? null : null;
  // a behaviour whose cast calls another behaviour's cast (`miasma.cast(ctx, slot, p, t)`) inherits that one's params
  // … and so does one that imports helpers from a sibling behaviour file (`import { wave } from './tidalWave'`)
  const delegates = [...s.matchAll(/\b(\w+)\.cast\(\s*ctx\s*,/g)].map(m => m[1]);
  for (const m of s.matchAll(/from '\.\/(\w+)'/g)) if (!delegates.includes(m[1])) delegates.push(m[1]);
  // ---- aliases → CAST.x
  // 처치 시 생성되는 소환물은 마지막 시전의 CAST 대신 현재 보유한 지속 보너스를 읽는다.
  s = s.replace(/\(1 \+ ctx\.mods\.duration\)/g, 'CAST.dur');
  for (const m of [...s.matchAll(/\w+\.n\[(\d+)\]\s*=\s*CAST\.(\w+)\s*;/g)]) {
    const k = m[1], x = m[2];
    s = s.replace(new RegExp(`\\*\\s*\\(\\s*\\w+\\.n\\[${k}\\]\\s*\\|\\|\\s*1\\s*\\)`, 'g'), `* CAST.${x}`);
    s = s.replace(new RegExp(`\\*\\s*\\w+\\.n\\[${k}\\]`, 'g'), `* CAST.${x}`);
    for (const a of [...s.matchAll(new RegExp(`const (\\w+) = \\w+\\.n\\[${k}\\](?: \\|\\| 1)?;`, 'g'))]) {
      s = s.replace(new RegExp(`\\*\\s*${a[1]}\\b`, 'g'), `* CAST.${x}`);
    }
  }
  for (const a of [...s.matchAll(/const (\w+) = CAST\.(area|dur|speed)\b[^;]*;/g)]) {
    s = s.replace(new RegExp(`\\*\\s*${a[1]}\\b`, 'g'), `* CAST.${a[2]}`);
  }
  const params: Record<string, ParamScale> = {};
  const conflicts: string[] = [];
  const P = (k: string): ParamScale => (params[k] ??= {});
  const setMod = (k: string, mod: ScaleMod, cap?: number) => {
    const p = P(k);
    if (p.mod && (p.mod !== mod || p.cap !== cap)) { if (!conflicts.includes(k)) conflicts.push(k); return; }
    p.mod = mod; if (cap !== undefined) p.cap = cap;
  };
  // ---- multiplicative
  for (const m of s.matchAll(/\*\s*(?:Math\.sqrt\(\s*CAST\.(area)\s*\)|CAST\.(area|dur|speed)\b)/g)) {
    for (const key of allKeys(leftChain(s, m.index!, true))) setMod(key, m[1] ? 'areaSqrt' : (m[2] as ScaleMod));
  }
  // ---- additive counts
  for (const m of s.matchAll(/\+\s*(?:Math\.min\(\s*(\d+)\s*,\s*CAST\.(extra|pierce|chains)\s*\)|CAST\.(extra|pierce|chains)\b)/g)) {
    for (const key of allKeys(leftChain(s, m.index!, false))) setMod(key, (m[2] ?? m[3]) as ScaleMod, m[1] !== undefined ? Number(m[1]) : undefined);
  }
  // ---- defaults
  for (const m of s.matchAll(new RegExp(PK + String.raw`\s*\?\?\s*(-?\d+(?:\.\d+)?)`, 'g'))) if (P(m[1]).def === undefined) P(m[1]).def = Number(m[2]);
  // ---- damage
  const dmgStarts: number[] = [];
  for (const m of s.matchAll(/\bdmg:\s*/g)) dmgStarts.push(m.index! + m[0].length);
  for (const m of s.matchAll(/\b(?:fxSpec|slotSpec)\(\s*[\w.]+\s*,\s*/g)) dmgStarts.push(m.index! + m[0].length);
  for (const m of s.matchAll(/\bamount\s*=(?!=)\s*/g)) dmgStarts.push(m.index! + m[0].length);
  for (const at of dmgStarts) for (const k of damageKeys(exprFrom(s, at))) P(k).damage = true;
  // every other level param the behaviour reads (an entry with no fields = read as is)
  for (const k of allKeys(s)) P(k);
  // fx updaters this file registers, and fx (beh / kind) it spawns: an fx spawned here but updated by another file's
  // updater reads THIS spell's level row there (e.g. thermalShock's 'meteorPit' runs hellfire.ts code)
  const registers = [...s.matchAll(/register(?:Spell)?Fx\(\s*'(\w+)'/g)].map(m => m[1]);
  const spawns = [...s.matchAll(/\b(?:beh|kind):\s*'(\w+)'/g)].map(m => m[1]);
  // combat v3: does the code make heavy hits (HitSpec.heavy = true) — 파쇄 (Shatter) on Frozen enemies
  const heavy = /\.(?:heavy|shatter)\s*=\s*true\b|\b(?:heavy|shatter):\s*true\b/.test(s);
  return { kind, params, conflicts, delegates, registers, spawns, heavy };
}

export function generateScaling(): string {
  // behaviour files, plus the parked modules (they register fx updaters some live spells still spawn)
  const files = readdirSync(BEH_DIR).filter(f => f.endsWith('.ts') && f !== 'index.ts').sort().map(f => join(BEH_DIR, f))
    .concat(readdirSync(PARKED_DIR).filter(f => f.endsWith('.ts')).sort().map(f => join(PARKED_DIR, f)));
  const out: Record<string, Record<string, ParamScale>> = {};
  const notes: string[] = [];
  const dele: Record<string, string[]> = {};
  const spawnsOf: Record<string, string[]> = {};
  const registrar: Record<string, string> = {};             // fx beh → kind of the file that registers its updater
  const heavyOf: Record<string, boolean> = {};
  for (const f of files) {
    const r = scanBehaviour(readFileSync(f, 'utf8'));
    if (!r.kind) r.kind = `@parked/${f.replace(/^.*[\\/]/, '').replace(/\.ts$/, '')}`;   // helper-only module
    out[r.kind] = r.params;
    dele[r.kind] = r.delegates;
    spawnsOf[r.kind] = r.spawns;
    heavyOf[r.kind] = r.heavy;
    for (const b of r.registers) registrar[b] ??= r.kind;
    if (r.conflicts.length) notes.push(`${r.kind}: ${r.conflicts.join(', ')}`);
  }
  for (const kind of Object.keys(spawnsOf)) for (const b of spawnsOf[kind]) {
    const owner = registrar[b];
    if (owner && owner !== kind && !dele[kind].includes(owner)) dele[kind].push(owner);
  }
  // inherit the params of delegated casts (own entries win); export names equal the kinds
  for (const kind of Object.keys(dele)) for (const d of dele[kind]) {
    const src = out[d];
    if (!src || d === kind) continue;
    for (const k of Object.keys(src)) if (!out[kind][k]) out[kind][k] = { ...src[k], from: d };
    if (heavyOf[d]) heavyOf[kind] = true;
  }
  const lines: string[] = [];
  lines.push('// GENERATED by tools/sim/genSpellScaling.ts from src/sim/spells/behaviours/*.ts — do not edit by hand.');
  lines.push('// Regenerate after changing a behaviour: npx tsx tools/sim/genSpellScaling.ts (tests/statRows.test.ts fails when stale).');
  lines.push('// Per behaviour kind → level param → how the behaviour scales it: mod (area · areaSqrt · dur · speed = × the cast');
  lines.push('// multiplier; extra · pierce · chains = + the flat count, cap = at most that many), def = the default used when the');
  lines.push('// level row lacks the key, damage = the value is dealt as damage (hitEnemy damage modifiers apply); {} = read as is;');
  lines.push('// from = inherited from a sibling behaviour whose cast / helpers this one calls.');
  if (notes.length) lines.push(`// Params scaled two different ways (the first is used): ${notes.join(' · ')}`);
  lines.push("export type ScaleMod = 'area' | 'areaSqrt' | 'dur' | 'speed' | 'extra' | 'pierce' | 'chains';");
  lines.push('export interface ParamScale { mod?: ScaleMod; cap?: number; def?: number; damage?: boolean; from?: string }');
  lines.push('export const PARAM_SCALING: Readonly<Record<string, Readonly<Record<string, ParamScale>>>> = {');
  const used = new Set(Object.values(SPELLS).map(d => d.kind));              // only kinds a spell uses
  for (const kind of Object.keys(out).filter(k => used.has(k)).sort()) {
    const ps = out[kind];
    const body = Object.keys(ps).sort().map(k => {
      const v = ps[k];
      const f: string[] = [];
      if (v.mod) f.push(`mod: '${v.mod}'`);
      if (v.cap !== undefined) f.push(`cap: ${v.cap}`);
      if (v.def !== undefined) f.push(`def: ${v.def}`);
      if (v.damage) f.push('damage: true');
      if (v.from) f.push(`from: '${v.from}'`);
      return f.length ? `    ${k}: { ${f.join(', ')} },` : `    ${k}: {},`;
    });
    lines.push(`  ${kind}: {`, ...body, '  },');
  }
  lines.push('};', '');
  lines.push('/** Behaviour kinds whose code makes heavy hits (HitSpec.heavy) — they can trigger 파쇄 (Shatter). Earth hits are');
  lines.push(' *  always heavy as well (reactions.ts isHeavy); use spellMakesHeavy() in src/data/spells/index.ts for both. */');
  const heavyKinds = Object.keys(heavyOf).filter(k => heavyOf[k] && used.has(k)).sort();
  lines.push(`export const HEAVY_KINDS: readonly string[] = [${heavyKinds.map(k => `'${k}'`).join(', ')}];`, '');
  return lines.join('\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  writeFileSync(SCALING_FILE, generateScaling());
  console.log(`wrote ${SCALING_FILE}`);
}
