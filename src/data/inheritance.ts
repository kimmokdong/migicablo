import { FUSIONS } from './spells';

export const MEMORY_WEIGHT = 1.3;
export function memoryRecipe(key?: string) {
  return typeof key === 'string' && Object.hasOwn(FUSIONS,key) ? FUSIONS[key] : undefined;
}
