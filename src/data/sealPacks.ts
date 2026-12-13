import { ENEMY_INDEX as E } from './enemies';
import type { SealArena } from '../world/types';

interface SealPack {
  escorts: [number, number];              // 가동 직후 감시자의 정예 호위
  leads: [number, number, number, number, number]; // 증원 5회마다 반복되는 선두
  followers: number[];                    // 처음부터 등장할 수 있는 추적형
  surprises: number[];
}

export const SEAL_PACKS: Record<SealArena, SealPack> = {
  plaza: {
    escorts: [E.wisp, E.shardling],
    leads: [E.dartling, E.wisp, E.hexwisp, E.shardling, E.dartling],
    followers: [E.shardling, E.wisp], surprises: [E.blinker, E.hexwisp, E.dartling],
  },
  rift: {
    escorts: [E.dartling, E.shardling],
    leads: [E.dartling, E.shardling, E.dartling, E.geode, E.shardling],
    followers: [E.shardling], surprises: [E.dartling, E.blinker, E.splitter],
  },
  flood: {
    escorts: [E.splitter, E.shardling],
    leads: [E.splitter, E.shardling, E.bloomwisp, E.splitter, E.shardling],
    followers: [E.shardling], surprises: [E.splitter, E.dartling, E.blinker],
  },
  prism: {
    escorts: [E.geode, E.hexwisp],
    leads: [E.geode, E.hexwisp, E.bloomwisp, E.geode, E.hexwisp],
    followers: [E.wisp], surprises: [E.hexwisp, E.ringOrb, E.prismCore],
  },
  pass: {
    escorts: [E.dartling, E.dartling],
    leads: [E.dartling, E.dartling, E.bulwark, E.dartling, E.shardling],
    followers: [E.shardling], surprises: [E.dartling, E.sentinel],
  },
};
