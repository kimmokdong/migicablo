# Goal
Build a single-file, offline, interactive HTML report that lets the designer analyse the balance of all 65 spells of
the game at a glance: a sortable / filterable table plus charts (scatter, ranked bars, level growth curves, growth-chain
and parent comparisons). The designer's request (Korean): "마법별로 데이터 나와있는거 한눈에 볼수있게 … html로 … 필터라던가
정렬이라던가 그외에 초당 데미지라던가 아니면 그래프곡선이라던가". All visible text of the report is Korean.

# Context
- Repo: a Three.js / TypeScript / Vite game. Run commands from the repo root. Node + `npx tsx` are available.
- Spell data: `src/data/spells/index.ts` exports `SPELLS` (id, `nameKo`, `elements`, `tier` — 0 base with levels 1–5,
  tier ≥ 1 evolved / fused are single complete forms), `CAST_PROFILES` (the cell: rapid / tap / channel / sustained and
  mana per level), `EVOLUTIONS`, `FUSIONS`, `SPELL_IDS`; `src/data/spells/dpsRef.ts` (reference sustained dps per spell);
  `src/data/elements.ts` (`ELEMENTS` with Korean names and colours); `src/data/reactions.ts` (`REACTIONS`,
  `REACTION_PRIMERS`); `src/i18n/index.ts` (`spellName`, `elementName`, `t`) and `src/i18n/ko.ts`.
- Measured data (already generated, do NOT re-run the measurement — it takes long):
  `tools/sim/out/balance/p0.json … p5.json` (per-spell measurements, all levels for base spells) and
  `tools/sim/out/balance/builds.json` (parent-pair builds). Their shapes are the `Meas` and `BuildVal` types in
  `tools/sim/spellTable.ts`; read that file's header comment for what every field means and how the combined verdict
  `V = 0.55·D + 0.20·min(3, C) + 0.25·T` is normalised (each part ÷ the median of the base spells at Lv5), and reuse its
  own exported / internal logic for V, group medians, flags and the power-spike ratios (evolution ÷ its Lv5 base;
  fusion ÷ the better single evolution, ÷ both Lv5 parents together, ÷ both evolutions together, ÷ the fused median)
  instead of re-deriving them differently. If that logic is not exported, export the minimum needed from
  `spellTable.ts` without changing its behaviour or output.
  The human-readable version of the same data is `tools/sim/out/spellTable.md` (use it to cross-check your numbers).
- Single-target numbers: `tools/sim/bossDummy.ts` measures a spell against the real boss (pinned, patterns off); it is
  fast. `tools/sim/out/spellTable_single.md` is its last report. Call the function from your generator to get numeric
  values (dps and damage per mana, alone and with the add trickle).
- Level rows shown on cards: `src/sim/statRows.ts` / `spellStats` (see how `tests/statRows.test.ts` calls it headless)
  — per-cast damage, cooldown, mana per level.

# Files to touch
- NEW `tools/sim/buildBalanceReport.ts` — generator: reads the JSON files above + game data, computes one record per
  spell (and per level for base spells), writes the report. Usage `npx tsx tools/sim/buildBalanceReport.ts`
  (options `--in <dir>` default `tools/sim/out/balance`, `--out <file>` default `docs/balance/spell-balance.html`).
- NEW `docs/balance/spell-balance.html` — generated output: ONE self-contained file (inline CSS + JS + the data as an
  embedded JSON `<script type="application/json">`), no network requests, no CDN, no external fonts, opens by
  double-click (`file://`).
- `package.json` — add script `"balance:report": "tsx tools/sim/buildBalanceReport.ts"`.
- `tools/sim/spellTable.ts` — only minimal `export`s if needed (no behaviour change).

# Done criteria
Data
- AC-01: every one of the 65 spells appears exactly once in the main table (base spells show their last level by
  default; a level switch "Lv1 / Lv2 / Lv3 / Lv4 / Lv5" re-points base rows). Korean name first, id in small text.
- AC-02: per row at least: 원소, 등급 (기본 / 진화 / 융합), 방식 (연사 / 단발 / 집중 / 지속), 종합 점수 V and its parts D / C / T,
  초당 피해 (budget-mode hp/s), 초당 처치, 마나당 피해 (hp/m), 초당 마나, 무리 크기별 효율 (S / L / 정지), 정예 상대 초당 피해,
  제어 (ctrl/s, slow/s), 화염구와 함께 쓸 때 상승분, 반응 비중, 보스 상대 초당 피해 (단독 / 잡몹 동반) and its % of the tier
  median, 기준 초당 피해 (dpsRef), 시전당 피해 · 재사용 대기 · 마나 from the level row, 그룹 중앙값 대비 배율, flags
  (▲ / ▼ outlier, ≈ unreliable cell, 보스에 약함 when below 50 % of its tier median on the boss).
  For evolutions: ÷ its Lv5 base with the target band 1.6–1.9. For fusions: the four ratios with their targets
  (a ≥ 1.4, b 1.5–1.8, c 0.9–1.1, d 0.8–1.3) and a pass / fail badge each.
- AC-03: numbers in the report match `tools/sim/out/spellTable.md` for the same cells (spot-check at least 10 spells
  across tiers in your self-check and say which).
Table
- AC-04: click a column header to sort ascending / descending (numeric sort for numbers; a visible sort arrow);
  sticky header and sticky first column; column-group toggles (기본 정보 / 종합 / 효율 / 제어·팀 / 보스 / 성장 목표) so the
  table can be narrowed.
- AC-05: filters in ONE row above everything, combinable, with a visible count "n / 65": 등급 chips, 방식 chips, 원소 chips
  (10), text search by Korean name or id, toggles "이상치만", "보스에 약함", "목표 미달", and a reset button. Filters apply to
  the table AND every chart at once.
- AC-06: "CSV 내보내기" downloads the currently filtered and sorted rows.
Charts (all inline SVG drawn by your own JS; every mark has a hover tooltip with the spell name and exact values;
clicking a mark selects that spell and scrolls / highlights its table row and opens the detail panel)
- AC-07: 산점도 — X and Y metric selectable from the numeric columns (default X 초당 마나, Y 초당 피해), log-scale toggle
  per axis, group-median reference lines.
- AC-08: 순위 막대 — horizontal bars of one selectable metric for the filtered spells, sorted, with the group median
  marked; shows all filtered spells (scrolls) or top / bottom 15.
- AC-09: 레벨 성장 곡선 — small multiples, one panel per base spell, Lv1–5 for a selectable metric (초당 피해 / 시전당 피해 /
  V / 마나당 피해), same y-scale option on / off.
- AC-10: 성장 사슬 — for the selected spell: its base at Lv5 → its evolution → every fusion it takes part in, as a bar
  comparison of one selectable metric, with the target bands drawn as shaded ranges.
- AC-11: 융합 대 재료 — for a selected fusion: bars for parent A Lv5, parent B Lv5, both Lv5 together, both evolutions
  together, the fusion; the four ratios shown as numbers with pass / fail.
- AC-12: 목표 달성 현황 — a compact overview: how many evolutions are inside 1.6–1.9 and how many fusions pass a / b / c / d
  (stat tiles + a dot strip of each ratio against its band so outliers are visible by name on hover).
Detail and compare
- AC-13: clicking a row opens a detail panel with every measured value for that spell, its level table (base), what it
  primes / detonates (reaction names in Korean), its growth chain and (if fused) the parent comparison.
- AC-14: up to 4 spells can be pinned and compared side by side (values in a table, best value per row marked).
General
- AC-15: a short Korean "읽는 법" section at the top explaining in plain words how the numbers were measured (enemies
  walk at a kiting player, minute-5 stats, budget mode, what V / D / C / T mean, that ≈ marks unreliable cells, that all
  values are bot measurements not human play) and the date the data was generated.
- AC-16: opens from `file://` with zero console errors; usable at 1280×720 and 1920×1080; table of 65 rows sorts and
  filters without visible lag; state (filters, sort, selected spell, chart metric choices) is kept in the URL hash so
  a view can be shared / reloaded.

Visual rules (binding — the reviewer checks them)
- Dark theme: page `#0b0b0b`, chart / panel surface `#191919`, primary text `#efefef`, secondary text `#9c9c9c`,
  gridlines `#303030` hairline, axis / baseline `#474747`, hairline borders `rgba(255,255,255,0.10)`.
- Colour encodes 등급 only, fixed and never re-assigned by rank or by filter: 기본 `#338ced`, 진화 `#e76624`, 융합
  `#00a888`. 방식 is encoded by marker SHAPE in the scatter (circle / square / triangle / diamond) with a legend.
  원소 is never a chart colour (ten is too many): show it as a text chip with a small swatch in tables and tooltips.
- Status colours are reserved for pass / fail / warning badges and always come with an icon + word: 달성 `#0aac23`,
  주의 `#fbb315`, 미달 `#dc3c3d`. Never use them for series.
- Never two y-scales on one chart. One measure per chart; different scales → separate charts or small multiples.
- Marks: bars thin with 4 px rounded data-ends anchored to the baseline and a 2 px surface-coloured gap between
  adjacent bars; lines 2 px; markers ≥ 8 px with a 2 px surface-coloured ring so overlaps stay readable; hover hit
  target larger than the mark.
- A legend whenever a chart shows ≥ 2 series; labels, values and legends in the text colours (never in the series
  colour); recessive grid; chart titles say what is shown, not a conclusion; any caveat (e.g. "≈ 편차 큼") is on the
  chart itself.
- Body text ≥ 13 px; numbers right-aligned with tabular figures; thousands separators; sensible rounding (no 6-digit
  decimals).

# Do NOT touch
- Any game code under `src/` (read only), spell data, balance numbers, tests, the files under `tools/sim/out/`
  (inputs), `dist/`, the servers on ports 4173 and 5173.
- No new npm dependencies. No network access needed or allowed in the report.
- Never permanently delete files. Use powershell -NoProfile -File "$HOME\.claude\trash.ps1" <path>.
- If the trash helper is missing or fails, stop deletion and report it.
- Do not put the Windows user name or absolute user paths into any committed file (use repo-relative paths).
- Do not commit or push.

# How to self-check
- `npx tsx tools/sim/buildBalanceReport.ts` → writes the file; print a one-line summary (spells, rows, size).
- `npx tsc --noEmit` stays clean.
- Open the generated file in a headless browser (Playwright is installed in this repo: see
  `tools/capture/capture.mjs`; a `file://` URL works) at 1280×720 and 1920×1080, take screenshots of: the table with a
  filter + sort applied, the scatter, the ranked bars, the level curves, a fusion's detail panel with the parent
  comparison, the compare view. Save them under `captures/balance/` and look at them; fix overlaps / overflow.
- Report: files written, the 10 spot-checked spells with report value vs `spellTable.md` value, console-error count,
  anything you could not implement and why.
