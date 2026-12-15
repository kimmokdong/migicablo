import { h } from './dom';
import './journey.css';

// 날개와 별은 정령의 위치와 따로 움직인다. 포인터 조준이나 시설 선택을 가리지 않는다.
export function light() {
  return h('span', 'wisp', { 'aria-hidden': 'true', html: `<svg viewBox="0 0 64 64" fill="none">
    <g fill="#b5fff4" stroke="#fff8ca" stroke-width="1.2">
      <path d="M26 35Q8 34 5 12Q23 18 26 35Z"/><path d="M38 35Q56 34 59 12Q41 18 38 35Z"/>
      <path d="M26 36Q14 36 12 47Q24 46 26 36Z"/><path d="M38 36Q50 36 52 47Q40 46 38 36Z"/>
    </g>
    <path d="M32 9Q34 24 45 33Q35 42 32 56Q29 42 19 33Q30 24 32 9Z" fill="#4be5e2" stroke="#ffe8a9" stroke-width="1.7"/>
    <path d="M32 21L39 33L32 45L25 33Z" fill="#ffffeb"/>
    <circle cx="32" cy="5" r="2.5" fill="#ffed98"/><circle cx="32" cy="60" r="1.5" fill="#fff4bd"/>
  </svg>` });
}

export class GuideLight {
  readonly orb = light();
  private name = h('span', 'guide-name display', null, '빛의 정령');
  private copy = h('span', 'guide-copy', { role: 'status', 'aria-live': 'polite' });
  private key = h('kbd');
  readonly note = h('div', 'guide-note', null,
    h('div', 'guide-voice', null,
      this.name,
      h('div', 'guide-line', null, this.key, this.copy)));
  private last = '';
  constructor(parent: HTMLElement) {
    this.orb.hidden = this.note.hidden = true;
    parent.append(this.orb, this.note);
  }
  fly(x: number, y: number, unit = '%') {
    this.orb.hidden = false;
    this.orb.style.left = x.toFixed(1) + unit;
    this.orb.style.top = y.toFixed(1) + unit;
  }
  say(text: string, key = '', echo = false) {
    const id = (echo ? 'echo' : '') + text + key;
    if (id === this.last) return;
    this.last = id;
    this.name.textContent = echo ? '봉인 속 잔향' : '빛의 정령';
    this.note.classList.toggle('echo-voice', echo);
    this.note.hidden = !text;
    this.key.hidden = !key;
    this.key.textContent = key;
    this.copy.textContent = text;
  }
  hide() { this.orb.hidden = true; this.say(''); }
}
