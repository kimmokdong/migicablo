// Rebuild every Blender-authored asset pack headlessly.  npm run assets [-- --render] [-- --only arch,enemies]
// Blender is located via BLENDER_PATH, then the default Windows install path, then `blender` on PATH.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const render = args.includes('--render');
const onlyArg = args.find((a) => a.startsWith('--only='))?.slice(7) ?? (args.includes('--only') ? args[args.indexOf('--only') + 1] : '');
const only = onlyArg ? onlyArg.split(',') : null;

const candidates = [process.env.BLENDER_PATH, 'C:\\Program Files\\Blender Foundation\\Blender 5.2\\blender.exe', 'blender'].filter(Boolean);
const blender = candidates.find((c) => c === 'blender' || existsSync(c));

// name → [script, flag that skips preview renders]
const PACKS = {
  arch: ['build_arch.py', '--norender'],
  nature: ['build_nature.py', '--no-preview'],
  landmarks: ['build_landmarks.py', '--no-preview'],
  enemies: ['build_enemies.py', '--no-render'],
  enemies2: ['build_enemies2.py', '--no-render'],
  player: ['build_pilgrim.py', '--no-render'],
};

let failed = 0;
for (const [name, [script, skipFlag]] of Object.entries(PACKS)) {
  if (only && !only.includes(name)) continue;
  const path = join(here, script);
  if (!existsSync(path)) { console.log(`- ${name}: ${script} not present, skipped`); continue; }
  const t0 = Date.now();
  const r = spawnSync(blender, ['--background', '--factory-startup', '--python', path, '--', ...(render ? [] : [skipFlag])], { encoding: 'utf8', maxBuffer: 64 << 20 });
  const ok = r.status === 0 && !/Traceback \(most recent call last\)/.test(r.stdout + r.stderr);
  console.log(`${ok ? 'ok ' : 'FAIL'} ${name.padEnd(10)} ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  if (!ok) { failed++; console.log((r.stdout + r.stderr).split('\n').slice(-25).join('\n')); }
}
process.exit(failed ? 1 : 0);
