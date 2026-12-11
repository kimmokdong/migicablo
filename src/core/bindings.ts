// Key bindings (control redesign 2026-12-11). Codes are KeyboardEvent.code values plus the pseudo-codes
// 'Mouse0' (left) / 'Mouse1' (middle) / 'Mouse2' (right) / 'WheelUp' / 'WheelDown'.
// The settings screen stores only the changed actions (Settings.keys); everything else stays at the default.
// Casting model v2 (2026-12-11): the ultimate action is gone. Saved maps that still hold an `ultimate` entry load fine —
// keyMap() only reads the actions listed in ACTIONS, so the stale entry is ignored (and dropped at the next save).
export type ActionId = 'slot1' | 'slot2' | 'slot3' | 'slot4' | 'slot5' | 'dash' | 'interact';
export const ACTIONS: readonly ActionId[] = ['slot1', 'slot2', 'slot3', 'slot4', 'slot5', 'dash', 'interact'];
export const DEFAULT_KEYS: Readonly<Record<ActionId, string>> = {
  slot1: 'Mouse0', slot2: 'Mouse2', slot3: 'KeyQ', slot4: 'KeyE', slot5: 'KeyR', dash: 'Space', interact: 'KeyG',
};
export type KeyMap = Record<ActionId, string>;

/** Live bindings read by the game every frame. Rebuilt by setBindings(). */
export const BIND = {
  slots: ['Mouse0', 'Mouse2', 'KeyQ', 'KeyE', 'KeyR'],
  dash: ['Space'], interact: ['KeyG'],
  autoToggle: ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5'],   // fixed
};

/** Codes that cannot be bound: movement, auto-cast toggles, menu keys and anything the browser acts on. */
const FIXED = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Escape', 'Tab', 'Enter', 'NumpadEnter',
  'KeyZ', 'KeyX', 'KeyC']);   // Z / X / C = reroll / banish / skip on the level-up cards (a cast key there would spend them)
export function bindable(code: string): boolean {
  if (!code || code === 'Unidentified' || FIXED.has(code)) return false;
  if (/^(Control|Alt|Meta|OS)/.test(code) || /^F\d+$/.test(code)) return false;    // Ctrl+W, Alt+←, F5 … belong to the browser
  if (/^Mouse/.test(code)) return code === 'Mouse0' || code === 'Mouse1' || code === 'Mouse2';   // side buttons = browser back/forward
  return /^(Key[A-Z]|Digit\d|Numpad\w+|Shift(Left|Right)|Space|CapsLock|Backquote|Minus|Equal|Bracket(Left|Right)|Backslash|Semicolon|Quote|Comma|Period|Slash|Wheel(Up|Down))$/.test(code);
}

/** Full key map from the saved partial one (unknown / unbindable / duplicate entries fall back to defaults). */
export function keyMap(saved?: Partial<Record<string, string>> | null): KeyMap {
  const m = { ...DEFAULT_KEYS } as KeyMap;
  if (!saved) return m;
  for (const a of ACTIONS) { const c = saved[a]; if (typeof c === 'string' && bindable(c)) m[a] = c; }
  const seen = new Set<string>();
  for (const a of ACTIONS) { if (seen.has(m[a])) return { ...DEFAULT_KEYS }; seen.add(m[a]); }
  return m;
}
/** Bind `code` to `action`; if another action already uses it the two swap. Returns a new map. */
export function rebind(cur: KeyMap, action: ActionId, code: string): KeyMap {
  const m = { ...cur };
  for (const a of ACTIONS) if (a !== action && m[a] === code) m[a] = cur[action];
  m[action] = code;
  return m;
}
/** Only the entries that differ from the defaults (what gets saved). */
export function keyDiff(m: KeyMap): Partial<Record<ActionId, string>> {
  const d: Partial<Record<ActionId, string>> = {};
  for (const a of ACTIONS) if (m[a] !== DEFAULT_KEYS[a]) d[a] = m[a];
  return d;
}
export function setBindings(saved?: Partial<Record<string, string>> | null): KeyMap {
  const m = keyMap(saved);
  BIND.slots = [m.slot1, m.slot2, m.slot3, m.slot4, m.slot5];
  BIND.dash = [m.dash]; BIND.interact = [m.interact];
  return m;
}
/** True when a wheel direction is bound to something (then the wheel no longer zooms the camera). */
export function wheelBound(code: 'WheelUp' | 'WheelDown'): boolean {
  return BIND.slots.includes(code) || BIND.dash.includes(code) || BIND.interact.includes(code);
}

const LABEL: Record<string, string> = {
  Mouse0: 'LMB', Mouse1: 'MMB', Mouse2: 'RMB', WheelUp: '휠↑', WheelDown: '휠↓', Space: 'Space', ShiftLeft: 'Shift', ShiftRight: 'R-Shift',
  CapsLock: 'Caps', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: "'",
  Comma: ',', Period: '.', Slash: '/',
};
/** Short label for a key code, shown on the skill bar and in the settings. */
export const keyLabel = (code: string): string => LABEL[code]
  ?? (code.startsWith('Key') ? code.slice(3) : code.startsWith('Digit') ? code.slice(5) : code.startsWith('Numpad') ? 'N' + code.slice(6) : code);
