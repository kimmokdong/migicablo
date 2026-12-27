import { BIND } from '../core/bindings';
import { touchDevice } from './touch';
import { EnemyState, nearestPoiIndex, PickupKind, type SimApi, type SimEvent, type SpellSlotView } from '../sim/api';
import { spellName, t } from '../i18n';
import { control, guiding, journeyEnabled, learned, remember, slotKey } from './journey';
import { reactionInfo, reactionName, statusNeedName, triggerName } from './reactionInfo';

export type Cue = { text: string; key?: string; target?: { x: number; y: number; z: number } };
function castCue(s: SpellSlotView, i: number): Cue {
  const key = slotKey(i), name = spellName(s.id);
  if (touchDevice) {
    if (s.aim === 'none') return { key, text: `적이 다가왔어. ${name} 마법을 눌러 봐!` };
    return { key, text: s.input === 'channel' || s.input === 'rapid'
      ? `${name} 마법을 꾹 누르면 가까운 적을 노려. 끌어서 방향을 바꿔 봐!`
      : `${name} 마법을 끌어 겨눈 뒤 손을 떼 봐. 톡 누르면 가까운 적을 노려!` };
  }
  if (i === 0) {
    const first: Record<string,string> = {
      fireball: '적이야! 마우스로 겨누고 화염구를 날려 봐.',
      chainLightning: '적이야! 마우스로 겨누고 연쇄 번개를 써 봐.',
      tidalWave: '적이야! 마우스로 방향을 잡고 해일을 일으켜 봐.',
    };
    if (first[s.id]) return { key, text: first[s.id] + ' 괜찮아, 손이 기억할 거야.' };
  }
  const aim = s.aim === 'point' ? '적이 모인 바닥을 가리켜.' : s.aim === 'none' ? '적이 다가왔어.' : '마우스로 적을 겨눠.';
  if (s.id === 'miasma') return { key, text: '독안개를 쓰고 움직여 봐. 지나간 길에 독이 남아.' };
  if (s.input === 'channel' || s.input === 'rapid') return { key, text: `${aim} 꾹 누르면 ${name} 시전!` };
  return { key, text: `${aim} ${name} 마법을 써 봐!` };
}

// 실제 플레이 시간만 센다. 카드 선택과 일시정지 중에는 연습 시간도 멈춘다.
export class JourneyCoach {
  private message?: Cue;
  private remaining = 0;
  private slow = 0;
  private firstAim = 0;
  private aimed = false;
  private practice = 0;
  private elapsed = 0;
  private recipe?: string;
  private dodgeHint = 0;
  private warned = false;
  private routed = false;
  private reactionHint = 0;
  private started = false;
  private done = false;
  private secondId = '';
  private startedAt = { x: 0, z: 0 };

  constructor(private sim: SimApi) {
    this.startedAt = { x: sim.player.x, z: sim.player.z };
  }

  get pace() {
    if (!guiding()) return 1;
    return this.firstAim > 0 ? .25 : this.slow > 0 ? .38 : 1;
  }

  private practiced(step: 'move' | 'cast' | 'second' | 'xp' | 'dash') {
    if (learned(step)) return;
    remember(step);
    // 첫 성공 뒤에만 쉰다. 연사나 대시를 반복해도 다음 안내가 계속 밀리지 않는다.
    this.practice = Math.max(this.practice, step === 'cast' ? 5 : 4);
  }

  observe(e: SimEvent): 'recipe' | undefined {
    if (this.done || !guiding()) return;
    switch (e.t) {
      case 'dash':
        this.practiced('dash');
        if (this.dodgeHint > 0) this.slow = this.dodgeHint = 0;
        break;
      case 'cast':
        if (e.manualSlot === undefined) break;
        if (e.manualSlot === 0) { this.firstAim = 0; this.practiced('cast'); }
        if (e.manualSlot === 1 || this.secondId === e.spellId) this.practiced('second');
        break;
      case 'spellChange':
        if (e.change === 'new' && this.sim.player.spells.length === 2 && !this.secondId) {
          this.secondId = this.sim.player.spells[1].id;
          this.practice = Math.max(this.practice, 4);
        }
        break;
      case 'castFail':
        if (e.reason === 'mana' && !learned('mana') && this.practice <= 0 && this.remaining <= 0 && this.dodgeHint <= 0) {
          remember('mana');
          this.notify('마나가 바닥났어. 시전을 잠깐 쉬면 다시 차올라. 무리하지 마, 이제 막 돌아왔잖아.', 5.5);
        }
        break;
      case 'reaction': {
        const recipe = reactionInfo(e.kind);
        if (!learned('react') && !this.recipe && recipe) {
          // 첫 시전 한 번으로 반응까지 일어나도 설명은 연습이 끝난 뒤에 들려준다.
          const result = t('reactionEffect.' + e.kind);
          this.recipe = e.kind === 'conductiveSurge' ? '봤어? 전도 방전이야. 젖은 적끼리 번개가 퍼져! 재앙 전엔 이런 거 없었는데.'
            : e.kind === 'evaporate' ? '방금 물이 증발하면서 불길이 커졌어! 젖은 적에게 불을 쓰면 두 배로 세져.'
            : `${statusNeedName(recipe.status)} + ${triggerName(recipe.element)} → ${reactionName(e.kind)}!  ${result}`;
          return 'recipe';
        }
        break;
      }
      case 'seal':
        if (e.stage === 'done') {
          remember('seal');
          this.slow = this.firstAim = this.dodgeHint = 0;
          this.notify('첫 봉인이 풀렸어! …정말 다시 켤 수 있었어. 우리, 다른 애들도 찾을 수 있겠지?', 6);
          this.done = true;
        }
        break;
    }
  }

  private notify(text: string, duration: number) {
    this.message = { text }; this.remaining = duration;
    this.practice = duration + 2.5;
  }

  tick(dt: number, trackSeal: () => boolean, views = this.sim.poiViews?.() ?? []): Cue | undefined {
    const sim = this.sim, p = sim.player;
    if (!journeyEnabled() || !p.alive || sim.bossActive) {
      this.slow = this.firstAim = this.remaining = this.dodgeHint = this.practice = 0;
      this.recipe = undefined;
      return;
    }
    if (sim.pendingOffer || sim.paused) return;
    this.remaining -= dt; this.slow -= dt; this.dodgeHint -= dt; this.firstAim -= dt;
    this.practice -= dt; this.elapsed += dt;
    if (this.done || !guiding()) return this.remaining > 0 ? this.message : undefined;
    if (!this.started) {
      this.started = true;
      remember('start');
    }
    if (!learned('move') && Math.hypot(p.x-this.startedAt.x, p.z-this.startedAt.z) > .6) this.practiced('move');
    // 작은 결정에는 pickup 이벤트가 없고 레벨업 순간 경험치가 0으로 돌아갈 수 있다.
    if (!learned('xp') && (p.xp > 0 || p.level > 1)) this.practiced('xp');
    const e = sim.enemies;
    let distance = Infinity, wet = false;
    for (let i = 0; i < e.count; i++) {
      if (e.state[i] !== EnemyState.Alive || e.ally?.[i]) continue;
      const d = Math.hypot(e.x[i]-p.x, e.z[i]-p.z);
      distance = Math.min(distance, d);
      if (d <= 13 && e.wet[i] > 0) wet = true;
    }
    if (!learned('dash') && !this.warned && p.dashCooldown <= 0 &&
        (distance < 3.8 || sim.fx.some(f => f.hostile && f.kind === 'telegraphCircle' && Math.hypot(f.x-p.x, f.z-p.z) < f.radius + .4))) {
      this.warned = true; this.dodgeHint = 3.5; this.slow = 1.8;
      this.firstAim = 0;
    }
    if (this.dodgeHint > 0) return { text: '위험해! 방향을 잡고 대시로 빠져나가!', key: control(BIND.dash[0]) };
    const poi = views[nearestPoiIndex(views, p.x, p.z)];
    if (poi?.usable && poi.kind === 'seal') {
      this.remaining = 0;
      return { key: control(BIND.interact[0]), text: '여기야. 놈들이 몰려올 거야. 봉인 장치를 켜고 빛나는 원 안에서 버텨 줘!' };
    }
    if (poi?.usable && (poi.kind === 'chest' || poi.kind === 'guardedChest') && !learned('chest')) {
      this.remaining = 0;
      return { key: control(BIND.interact[0]), text: '보관함이다! 재앙 전에 누가 남겨 둔 걸까? 쓸 만한 유물이 있으면 좋겠다.' };
    }
    if (views.some(v => v.kind === 'seal' && (v.state === 'channel' || v.state === 'paused'))) return;
    if (this.remaining > 0) return this.message;
    const first = p.spells[0];
    if (!learned('cast') && first && !first.auto && distance < 16 && (this.practice <= 0 || distance < 9 || this.aimed)) {
      if (!this.aimed) { this.aimed = true; this.firstAim = 3.2; }
      return castCue(first, 0);
    }
    if (this.practice > 0) return;
    if (this.recipe) {
      this.notify(this.recipe, 6.5);
      this.recipe = undefined;
      remember('react');
      this.slow = .65;
      return this.message;
    }
    if (!learned('move')) return { key: touchDevice ? '왼쪽 스틱' : 'W A S D', text: '움직이면서 적과 거리를 벌려 봐.' };
    if (!learned('second') && p.spells.length > 1) {
      const i = this.secondId ? p.spells.findIndex(s => s.id === this.secondId) : 1;
      if (i >= 0 && !p.spells[i].auto && distance < 16) return castCue(p.spells[i], i);
    }
    if (!learned('react') && first?.id === 'tidalWave' && distance < 12 && this.reactionHint < 5) {
      this.reactionHint += dt;
      if (this.reactionHint >= 5) this.practice = 4;
      const rain = sim.config.world.environment.weather === 'rain';
      return { key:slotKey(0), text:rain ? '비 덕분에 해일이 더 넓게 퍼져. 적이 몰려오는 쪽으로 한 번 더 밀어 봐!'
        : '적들이 한데 모였어. 해일로 밀어내고 거리를 벌려 봐!' };
    }
    if (!learned('react') && wet && this.reactionHint < 5) {
      const i = p.spells.findIndex(s => !s.auto && ['chainLightning','fireball','frostLances'].includes(s.id));
      if (i >= 0) {
        this.reactionHint += dt;
        if (this.reactionHint >= 5) this.practice = 4;
        return { key: slotKey(i), text: `저 녀석, 흠뻑 젖었어. 지금 ${spellName(p.spells[i].id)} 마법을 써 봐!` };
      }
    }
    if (!learned('xp') && sim.stats.kills > 0) {
      const gems = sim.pickups;
      let best = 22, index = -1;
      for (let i = 0; i < gems.count; i++) {
        if (gems.kind[i] !== PickupKind.Xp && gems.kind[i] !== PickupKind.XpBig) continue;
        const d = Math.hypot(gems.x[i]-p.x, gems.z[i]-p.z);
        if (d < best) { best = d; index = i; }
      }
      if (index >= 0) return { text: '저 빛나는 결정, 흩어졌던 네 원소야! 가까이 가면 경험치로 돌아와.',
        target: { x: gems.x[index], y: gems.y[index]+1.1, z: gems.z[index] } };
    }
    if (!this.routed && this.elapsed >= 15 && (p.level > 1 || (learned('xp') && learned('cast')))) {
      this.routed = true;
      if (trackSeal()) {
        this.notify('찾았다! 성역에서 들었던 그 소리야. 미니맵의 금빛 길을 따라 첫 봉인으로 가자!', 6.5);
        return this.message;
      }
    }
  }
}
