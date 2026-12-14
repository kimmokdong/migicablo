import type { RunStats } from '../sim/api';

export const worldSources = ['dot','reaction','world','other'];
export function damageSources(s: RunStats) {
  const list = new Map<string, number>();
  for (const [key, dmg] of Object.entries(s.damageBySpell)) {
    const id = worldSources.includes(key) ? 'world' : key;
    if (dmg > 0) list.set(id, (list.get(id) ?? 0) + dmg);
  }
  return [...list].sort((a,b) => b[1] - a[1]);
}
export function breakdown(s: RunStats, id: string, fallback = 0) {
  if (id === 'world') {
    const total = worldSources.reduce((n, k) => n + (s.damageBySpell[k] ?? 0), 0);
    return { total, base: total, reaction: 0, percent: 0 };
  }
  const total = s.damageBySpell[id] ?? fallback;
  const reaction = Math.min(total, s.reactionDamageBySpell?.[id] ?? (id === 'reaction' ? total : 0));
  return { total, reaction, base: total - reaction, percent: total ? Math.round(100 * reaction / total) : 0 };
}
