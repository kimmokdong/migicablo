import './hitLab.css';

const effects = {
  pose: '기본 피격 모션', flash: '캐릭터 섬광', recoil: '방향별 반동', blink: '무적 시간 점멸',
  shards: '마력 파편', stop: '순간 정지', camera: '카메라 충격', edge: '화면 가장자리',
  trail: '체력바 잔상', sound: '피격음', bass: '저음 충격', shield: '보호막 전용 연출',
};
export type Effect = keyof typeof effects;
const keys = Object.keys(effects) as Effect[];
const recommended: Effect[] = ['pose', 'flash', 'recoil', 'shards', 'camera', 'trail', 'sound', 'shield'];
const original: Effect[] = ['pose', 'camera', 'edge', 'sound'];
const storageKey = 'arcanova.hitLab.v1';
function readSelection() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
    if (Array.isArray(saved)) return keys.filter(k => saved.includes(k));
  } catch { /* 저장 기능 없이도 실험할 수 있다. */ }
  return recommended;
}

export function hitControls() {
  const root = document.createElement('div');
  root.id = 'hit-lab';
  document.body.classList.add('hit-preview');
  document.body.append(root);
  document.title = '피격 실험실 · 아르카노바';
  root.innerHTML = `
    <section class="hl-view">
      <div class="hl-edge"></div>
      <div class="hl-health">
        <img src="${import.meta.env.BASE_URL}assets/ui/ui_heart.webp" alt="">
        <div><div class="hl-readout"><strong>체력</strong><span id="hl-value">100 / 100</span></div>
        <div class="hl-bar"><i></i><b></b><em></em></div></div>
      </div>
      <div class="hl-camera"><button id="hl-zoom">전투 시점</button><button id="hl-motion">이동 켜기</button></div>
      <div class="hl-status" role="status">전장을 불러오는 중…</div>
      <div class="hl-play">
        <div class="hl-ab"><button id="hl-a">A　기존 연출</button><button id="hl-b">B　내 조합</button></div>
        <div class="hl-actions"><button id="hl-fire">▶　한 번 맞기 <kbd>Space</kbd></button>
          <button id="hl-loop">↻　반복</button><button id="hl-slow">0.25배속</button></div>
      </div>
    </section>
    <aside>
      <header><small>◆　A R C A N O V A</small><h1>피격 실험실</h1></header>
      <div class="hl-body">
        <h2>피격 조건</h2>
        <div class="hl-grid" id="hl-power"><button>약</button><button>강</button><button>치명</button><button>보호막</button></div>
        <div class="hl-grid" id="hl-direction"><button>왼쪽</button><button>오른쪽</button><button>위</button><button>아래</button></div>
        <h2>내 조합 <span id="hl-count"></span></h2>
        <div class="hl-grid"><button id="hl-recommend">추천</button><button id="hl-all">모두 켜기</button><button id="hl-none">모두 끄기</button></div>
        <p>체크하면 조합에 반영됩니다. ▷로 하나씩 보세요.</p>
        ${keys.map(k => `<div class="hl-effect"><label><input type="checkbox" value="${k}">${effects[k]}</label>
          <button data-solo="${k}" aria-label="${effects[k]} 단독 재생" title="${effects[k]}만 재생">▷</button></div>`).join('')}
      </div>
      <footer><button id="hl-copy">내 조합 복사</button><textarea hidden readonly aria-label="선택한 피격 연출"></textarea></footer>
    </aside>`;
  const get = <T extends HTMLElement = HTMLElement>(s: string) => root.querySelector<T>(s)!;
  const btn = (s: string) => get<HTMLButtonElement>('#hl-' + s);
  const checks = [...root.querySelectorAll<HTMLInputElement>('input')];
  const selected = new Set(readSelection());
  let power = 1, direction = 0, baseline = false, loop = false, slow = false, wide = false, move = false;
  const status = get('.hl-status');
  const pressed = (el: HTMLElement, on: boolean) => el.setAttribute('aria-pressed', String(on));
  const group = (name: string) => [...root.querySelectorAll<HTMLButtonElement>('#hl-' + name + ' button')];
  const powers = group('power'), directions = group('direction');
  function sync() {
    powers.forEach((b, i) => pressed(b, i === power));
    directions.forEach((b, i) => pressed(b, i === direction));
    pressed(btn('a'), baseline); pressed(btn('b'), !baseline);
    pressed(btn('loop'), loop); pressed(btn('slow'), slow);
    pressed(btn('zoom'), wide); pressed(btn('motion'), move);
    btn('motion').textContent = move ? '이동 끄기' : '이동 켜기';
    btn('zoom').textContent = wide ? '가까이 보기' : '전투 시점';
    btn('loop').textContent = loop ? 'Ⅱ　중지' : '↻　반복';
    checks.forEach(el => el.checked = selected.has(el.value as Effect));
    get('#hl-count').textContent = selected.size + ' / ' + keys.length;
  }
  const controls = {
    root, status, edge: get('.hl-edge'), bar: get('.hl-bar'), hp: get('.hl-bar b'),
    trail: get('.hl-bar i'), shield: get('.hl-bar em'), value: get('#hl-value'),
    get wide() { return wide; }, get move() { return move; }, get slow() { return slow; },
    get loop() { return loop; },
    shot(solo?: Effect) {
      const a = !solo && baseline;
      // 체력 잔상과 붉은 가장자리는 체력 피해가 있어야 보인다.
      const shield = solo === 'shield' || (power === 3 && solo !== 'trail' && solo !== 'edge');
      const damage = shield ? 0 : [7, 18, 32, 18][power];
      const enabled = solo ? new Set([solo]) : a ? new Set(original) : new Set(selected);
      return { enabled, damage, shield, direction, baseline: a, moving: move || solo === 'stop',
        name: (solo ? '단독 · ' + effects[solo] : a ? 'A · 기존 연출' : 'B · 내 조합') +
          (shield ? '　보호막 흡수' : '　−' + damage + ' HP') };
    },
    play: (_solo?: Effect) => {},
  };
  function play(solo?: Effect) {
    sync();
    controls.play(solo);
  }
  function change(list: Effect[]) {
    baseline = false;
    selected.clear();
    for (const k of list) selected.add(k);
    try { localStorage.setItem(storageKey, JSON.stringify(list)); } catch { /* 현재 탭에서만 유지한다. */ }
    play();
  }
  powers.forEach((b, i) => b.onclick = () => { power = i; play(); });
  directions.forEach((b, i) => b.onclick = () => { direction = i; play(); });
  checks.forEach(el => el.onchange = () => change(checks.filter(c => c.checked).map(c => c.value as Effect)));
  root.querySelectorAll<HTMLButtonElement>('[data-solo]').forEach(b => b.onclick = () => {
    loop = false;
    play(b.dataset.solo as Effect);
  });
  btn('recommend').onclick = () => change(recommended);
  btn('all').onclick = () => change(keys);
  btn('none').onclick = () => change([]);
  btn('a').onclick = () => { baseline = true; play(); };
  btn('b').onclick = () => { baseline = false; play(); };
  btn('fire').onclick = () => play();
  btn('loop').onclick = () => { loop = !loop; if (loop) play(); else sync(); };
  btn('slow').onclick = () => { slow = !slow; play(); };
  btn('zoom').onclick = () => { wide = !wide; play(); };
  btn('motion').onclick = () => { move = !move; play(); };
  const fallback = get<HTMLTextAreaElement>('textarea');
  btn('copy').onclick = async () => {
    const list = (on: boolean) => keys.filter(k => selected.has(k) === on).map(k => effects[k]).join(', ') || '없음';
    const text = `피격 연출에 반영할 효과 · ${list(true)}\n제외할 효과 · ${list(false)}`;
    try {
      await navigator.clipboard.writeText(text);
      btn('copy').textContent = '복사 완료 ✓';
      setTimeout(() => btn('copy').textContent = '내 조합 복사', 1600);
    } catch {
      fallback.hidden = false; fallback.value = text; fallback.select();
    }
  };
  const key = (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.target === fallback || root.inert) return;
    if (e.code === 'Space' && e.target instanceof HTMLInputElement && e.target.matches(':focus-visible')) return;
    if (!['KeyA', 'KeyB', 'Space'].includes(e.code)) return;
    e.preventDefault();
    if (e.repeat) return;
    if (e.code !== 'Space') baseline = e.code === 'KeyA';
    play();
  };
  window.addEventListener('keydown', key);
  sync();
  root.inert = true;
  return Object.assign(controls, { dispose() {
    root.remove(); document.body.classList.remove('hit-preview'); window.removeEventListener('keydown', key);
  } });
}
