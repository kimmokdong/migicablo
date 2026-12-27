import { TouchInput } from './touch';
import type { PlayerState } from '../sim/api';
import { h, touchButton } from './dom';
import type { GameUI } from './index';
import './touch.css';

type Mode = 'home' | 'combat' | 'off';

/** 스틱과 주문, 상호작용은 독립적으로 입력받고 사용 가능 여부는 HUD가 표시한다. */
export class TouchControls {
  readonly input = new TouchInput();
  private mode: Mode = 'off';
  private player?: PlayerState;
  private knob = h('i');
  private dashHint = h('span', 'dash-hint');
  private stick = h('div', 'touch-stick', { role: 'group', 'aria-label': '이동 · 같은 방향으로 두 번 밀어 대시' },
    h('b', null, { 'aria-hidden': true }), this.knob, this.dashHint);
  private field = h('div', 'touch-field', { hidden: true, 'data-ui-click': true });
  private pinch = new Map<number, PointerEvent>();
  private cancel = h('div', 'touch-cancel', { hidden: true }, '×', h('small', null, null, '시전 취소'));
  private aiming?: number;
  private cancelX = 0;
  private cancelY = 0;
  private pause = h('button', 'touch-pause', { type:'button', 'aria-label':'일시정지' });
  private pad = h('div', 'touch-pad', { hidden: true, 'data-ui-click': true }, this.stick, this.cancel, this.pause);
  private captures = new Map<number, HTMLElement>();

  constructor(private ui: GameUI, interact: () => void, zoom: (delta: number) => void) {
    ui.root.prepend(this.field);
    ui.root.append(this.pad);
    touchButton(this.pause).onclick = () => ui.pause();
    // 빈 전장에 닿은 두 손가락만 줌에 사용한다. 이동과 조준을 함께 해도 배율은 변하지 않는다.
    this.field.onpointerdown = e => {
      if (this.pinch.size >= 2 || e.pointerType !== 'touch') return;
      this.pinch.set(e.pointerId, e);
      this.field.setPointerCapture(e.pointerId);
    };
    this.field.onpointermove = e => {
      const old = this.pinch.get(e.pointerId);
      if (!old) return;
      for (const [id, other] of this.pinch) if (id !== e.pointerId) {
        const distance = (v: PointerEvent) => Math.hypot(v.clientX - other.clientX, v.clientY - other.clientY);
        zoom((distance(old) - distance(e)) * .065);
      }
      this.pinch.set(e.pointerId, e);
    };
    this.field.onlostpointercapture = e => { this.pinch.delete(e.pointerId); };
    const action = ui.hud.touchInteract;
    if (action) {
      // 이동 중 손을 뗄 때까지 기다리면 범위를 지나칠 수 있다. 여기서 시작한 터치만 한 번 받는다.
      const use = () => { if (this.mode === 'combat' && !action.hidden) interact(); };
      action.onpointerdown = e => {
        if (e.button !== 0) return;
        e.preventDefault();
        use();
      };
      action.onclick = e => { if (e.detail === 0) use(); }; // 키보드 및 접근성 도구
    }
    let cx = 0, cy = 0, radius = 1;
    const move = (e: PointerEvent) => {
      if (!this.input.move(e.pointerId, e.clientX - cx, e.clientY - cy, radius, e.timeStamp)) return;
      this.knob.style.transform = `translate(${this.input.moveX * radius}px,${this.input.moveY * radius}px)`;
    };
    this.stick.onpointerdown = e => {
      if (this.mode === 'off' || this.stick.classList.contains('pressed')) return;
      const r = this.stick.getBoundingClientRect();
      cx = r.left + r.width / 2;
      cy = r.top + r.height / 2;
      radius = r.width * .32;
      this.capture(e, this.stick);
      move(e);
    };
    this.stick.onpointermove = e => { if (this.captures.has(e.pointerId)) move(e); };
    ui.hud.el.querySelectorAll<HTMLElement>('.hud-slots .slot').forEach((el, slot) => {
      el.dataset.uiClick = '';
      el.onpointerdown = e => {
        const spell = this.player?.spells[slot];
        if (this.mode !== 'combat' || !spell || el.classList.contains('pressed')) return;
        this.capture(e, el);
        this.input.press(e.pointerId, slot, spell, e.clientX, e.clientY, performance.now());
        if (spell.input !== 'rapid' && spell.input !== 'channel') {
          this.aiming = e.pointerId;
          this.cancel.hidden = false;
          const r = this.cancel.getBoundingClientRect();
          this.cancelX = r.left + r.width / 2;
          this.cancelY = r.top + r.height / 2;
        }
      };
      el.onpointermove = e => {
        this.input.drag(e.pointerId, e.clientX, e.clientY);
        if (this.aiming === e.pointerId) this.cancel.classList.toggle('armed', this.isCancel(e));
      };
    });
  }

  private isCancel(e: PointerEvent) {
    return this.aiming === e.pointerId && Math.hypot(e.clientX - this.cancelX, e.clientY - this.cancelY) < 34;
  }

  private hideCancel() {
    this.aiming = undefined;
    this.cancel.hidden = true;
    this.cancel.classList.remove('armed');
  }

  private capture(e: PointerEvent, el: HTMLElement) {
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    this.captures.set(e.pointerId, el);
    el.classList.add('pressed');
    el.onpointerup = el.onpointercancel = el.onlostpointercapture = end => {
      if (!this.captures.delete(end.pointerId)) return;
      if (end.type === 'pointerup') this.input.drag(end.pointerId, end.clientX, end.clientY);
      this.input.release(end.pointerId, end.type !== 'pointerup' || this.isCancel(end), end.timeStamp);
      if (end.pointerId === this.aiming) this.hideCancel();
      el.classList.remove('pressed');
      if (el === this.stick) this.knob.style.transform = '';
    };
  }

  reset() {
    this.input.clear();
    this.pinch.clear();
    this.hideCancel();
    this.knob.style.transform = '';
    for (const [id, el] of this.captures) {
      el.classList.remove('pressed');
      if (el.hasPointerCapture(id)) el.releasePointerCapture(id);
    }
    this.captures.clear();
  }

  sync(mode: Mode, player?: PlayerState) {
    this.player = player;
    if (this.mode !== mode) {
      this.reset();
      this.mode = mode;
      this.field.hidden = this.pad.hidden = mode === 'off';
      this.pause.hidden = mode !== 'combat';
      this.ui.root.dataset.touch = mode;
    }
    if (mode === 'off') return;
    const left = player?.dashCooldown ?? 0;
    const available = !left || (player as { dashCharges?: number })?.dashCharges;
    const hint = available ? '»  두 번 밀어 대시' : `대시  ${left.toFixed(1)}s`;
    if (this.dashHint.textContent !== hint) {
      this.dashHint.textContent = hint;
      this.stick.classList.toggle('cooling', !available);
      this.stick.style.setProperty('--dash-ready', String(available ? 1 : 1 - left / (player?.dashCooldownMax || 1)));
    }
  }
}
