# 아트 명세 — UI 이미지 (Codex 생성)

작성 2026-12-11. 사용자 결정: UI 품질을 위해 Codex 이미지 생성을 쓴다(원래 기획서의 "외부 AI 이미지 금지"를 UI 에셋에 한해 변경). 사용한 에셋은 `THIRD_PARTY_NOTICES.md`에 기록한다.

대상/소비 코드: DOM/CSS UI. 주문 칸(`src/ui/hud.ts` `.slot`, 4.3rem 마름모), 레벨업 카드(`src/ui/offer.ts` `.card` 18.5rem × 30rem 이상, 메달 7.6rem 마름모), 패널(`src/ui/theme.css` `--plate`), 초상화 고리(`.hud` 좌상단), 구분선. 아이콘은 지금 `src/ui/icons.ts`의 `spellIcon(id)`가 SVG 문자열을 돌려준다 — 래스터 아이콘은 같은 자리에 `<img>`로 들어가고 CSS 마름모 `clip-path`로 잘린다. three.js 텍스처로는 쓰지 않는다.
팔레트: 바탕 #08060D / #120D1B (보랏빛 검정) · 금 #D4B06A, 밝은 금 #F6E3A8, 어두운 금 #6B5128 · 비전 보라 #9A7BFF · 위험(적 전용, UI 장식에 쓰지 않음) #FF2F6D · 원소 색: 화염 #FFB84A/#FF5A1F, 물 #4FC3F7, 얼음 #BEEBFF/#6FC8FF, 번개 #E9E4FF/#7C6CFF, 독 #9BE23C, 바람 #D8FFF2/#8FE8CF, 대지 #C98B4B/#E6C27A, 빛 #FFF3B0/#FFD35A, 암흑 #9D4EDD, 중력 #FF7AE0/#2B1B6B
형태/선: 가는 금 세공선(1~3px 느낌), 마름모, 뾰족한 끝, 대칭. 둥근 웹 카드·알약 모양·두꺼운 테두리·그림자 패널·이모지 금지. 장식은 절제 — 모서리와 중심에만.
시점/빛: 장식은 정면 평면, 위에서 오는 약한 빛으로 금속 광택. 아이콘은 정면 구도, 주제가 스스로 빛나는 발광체, 배경은 어두운 보랏빛.
해상도/표시: 아이콘 원본 256×256 → 표시 55~120px (선형 필터), 주제는 가운데 마름모 안전 영역(가로·세로 중앙 60%) 안에. 장식은 원본 256~768px → 표시 1/2~1/4. 장식의 투명은 "순수 검정 배경으로 생성 → Claude가 밝기로 알파 추출"(가짜 체크무늬 방지).
UI: 제목은 명조 계열 세리프, 본문은 산세리프(이미지에 글자를 넣지 않는다). 대비는 어두운 판 위 밝은 금/원소 색. 버튼 상태·피드백은 CSS가 담당.

**방향 (사용자 선택 2026-12-11, 후보 3종 비교 뒤)**: 틀은 A "세공 금선"(가는 금선, 여백, 작은 마름모 끝장식), 아이콘은 B "보석 세공" 그림체(명암이 강한 고밀도 일러스트). 비교 보드: `captures/ui_cand_board.png`(git 제외), 후보 원본: `tools/ui/raw/cand/{A,B,C}/`.

생성 프롬프트는 브리프 파일에 있다(영문): 후보 `docs/game/codex-brief-ui-art-candidates.md`, 본 묶음 `docs/game/codex-brief-ui-art.md`. 장식은 순수 검정 배경으로 생성하고 `tools/ui/key_alpha.py`로 밝기에서 알파를 뽑는다.

| id | filename (게임용) | 원본 | px size | transparency | format | status |
|---|---|---|---|---|---|---|
| orn-slot | public/assets/ui/slot_frame.png | tools/ui/raw/final/slot_frame.png → `slot_frame_bold.png`(MaxFilter 5로 선을 굵힘) | 256 × 256 | transparent | PNG | verified |
| orn-card | public/assets/ui/card_frame.png | tools/ui/raw/cand/A/card_frame.png | 512 × 832 | transparent | PNG | verified |
| orn-corner | public/assets/ui/corner_ornament.png | tools/ui/raw/final/corner_ornament.png | 256 × 256 | transparent | PNG | verified |
| orn-portrait | public/assets/ui/portrait_frame.png | tools/ui/raw/final/portrait_frame.png | 256 × 256 | transparent | PNG | verified |
| orn-divider | public/assets/ui/divider.png | tools/ui/raw/final/divider.png | 1024 × 96 | transparent | PNG | verified |
| tex-plate | public/assets/ui/plate_texture.webp | tools/ui/raw/final/plate_texture.png | 512 × 512 | opaque, seamless | WebP | verified |
| ico-fireball | public/assets/ui/spell_fireball.webp | tools/ui/raw/cand/B/icon_fire.png | 256 × 256 | opaque | WebP | verified |
| ico-frostLances | public/assets/ui/spell_frostLances.webp | tools/ui/raw/cand/B/icon_ice.png | 256 × 256 | opaque | WebP | verified |
| ico-chainLightning | public/assets/ui/spell_chainLightning.webp | tools/ui/raw/cand/B/icon_lightning.png | 256 × 256 | opaque | WebP | verified |
| ico-tidalWave | public/assets/ui/spell_tidalWave.webp | tools/ui/raw/final/icons/spell_tidalWave.png | 256 × 256 | opaque | WebP | verified |
| ico-miasma | public/assets/ui/spell_miasma.webp | …/spell_miasma.png | 256 × 256 | opaque | WebP | verified |
| ico-galeBlades | public/assets/ui/spell_galeBlades.webp | …/spell_galeBlades.png | 256 × 256 | opaque | WebP | verified |
| ico-stoneSpires | public/assets/ui/spell_stoneSpires.webp | …/spell_stoneSpires.png | 256 × 256 | opaque | WebP | verified |
| ico-prismRay | public/assets/ui/spell_prismRay.webp | …/spell_prismRay.png (2차 생성본) | 256 × 256 | opaque | WebP | verified |
| ico-umbralField | public/assets/ui/spell_umbralField.webp | …/spell_umbralField.png | 256 × 256 | opaque | WebP | verified |
| ico-gravityWell | public/assets/ui/spell_gravityWell.webp | …/spell_gravityWell.png | 256 × 256 | opaque | WebP | verified |
| ico-hellfire | public/assets/ui/spell_hellfire.webp | tools/ui/raw/final/icons2/spell_hellfire.png | 256 × 256 | opaque | WebP | verified |
| ico-glacierLances | public/assets/ui/spell_glacierLances.webp | tools/ui/raw/final/icons2/spell_glacierLances.png | 256 × 256 | opaque | WebP | verified |
| ico-arcLash | public/assets/ui/spell_arcLash.webp | tools/ui/raw/final/icons2/spell_arcLash.png | 256 × 256 | opaque | WebP | verified |
| ico-stormDeluge | public/assets/ui/spell_stormDeluge.webp | tools/ui/raw/final/icons2/spell_stormDeluge.png | 256 × 256 | opaque | WebP | verified |
| ico-infernoTornado | public/assets/ui/spell_infernoTornado.webp | tools/ui/raw/final/icons2/spell_infernoTornado.png | 256 × 256 | opaque | WebP | verified |
| ico-emSingularity | public/assets/ui/spell_emSingularity.webp | tools/ui/raw/final/icons2/spell_emSingularity.png | 256 × 256 | opaque | WebP | verified |
| ico-thermalShock | public/assets/ui/spell_thermalShock.webp | tools/ui/raw/final/icons2/spell_thermalShock.png | 256 × 256 | opaque | WebP | verified |
| ico-greatTsunami | public/assets/ui/spell_greatTsunami.webp | tools/ui/raw/final/icons3/spell_greatTsunami.png | 256 × 256 | opaque | WebP | verified |
| ico-plagueSpores | public/assets/ui/spell_plagueSpores.webp | tools/ui/raw/final/icons3/spell_plagueSpores.png | 256 × 256 | opaque | WebP | verified |
| ico-eyeOfStorm | public/assets/ui/spell_eyeOfStorm.webp | tools/ui/raw/final/icons3/spell_eyeOfStorm.png | 256 × 256 | opaque | WebP | verified |
| ico-tectonicShift | public/assets/ui/spell_tectonicShift.webp | tools/ui/raw/final/icons3/spell_tectonicShift.png | 256 × 256 | opaque | WebP | verified |
| ico-sanctumPrisms | public/assets/ui/spell_sanctumPrisms.webp | tools/ui/raw/final/icons3/spell_sanctumPrisms.png | 256 × 256 | opaque | WebP | verified |
| ico-voidVeil | public/assets/ui/spell_voidVeil.webp | tools/ui/raw/final/icons3/spell_voidVeil.png | 256 × 256 | opaque | WebP | verified |
| ico-singularity | public/assets/ui/spell_singularity.webp | tools/ui/raw/final/icons3/spell_singularity.png | 256 × 256 | opaque | WebP | verified |

## 나중 묶음 (이번에 만들지 않음)
진화·융합 마법 아이콘(재설계 뒤), 각인 12종·유물 19종 아이콘, 순례자 초상화 3장(3D 모델과 맞춰야 함), 원소 문장 10종, 타이틀 화면 그림.

## Claude 검증 (2026-12-11)
| id | 파일 존재 | 실측 크기·형식 | 알파 실측 | 육안 결과·증거 | 판정 |
|---|---|---|---|---|---|
| 장식 5종 원본 | 있음 | 512 × 512 (구분선 1024 × 96, 카드 틀 512 × 832) PNG RGB | 네 모서리와 빈 영역 (0,0,0) → 키 추출 뒤 빈 영역 알파 0 | 가는 금선, 대칭. 주문 칸 틀은 요청보다 가늘게 나와 후처리로 굵힘. `captures/ui_final_raw_sheet.png` | verified |
| tex-plate | 있음 | 512 × 512 | 불투명, 최대 채널값 25/255 | 무늬가 거의 없는 어두운 질감 | verified |
| 아이콘 9종 | 있음 | 원본 512 × 512 PNG → 256 × 256 WebP | 불투명, 모서리 (8,6,13) | 한 벌로 보임, 주제가 중앙 마름모 안 | verified |
| ico-prismRay 1차 | 있음 | 512 × 512 | 불투명 | 주제가 작고 배경에 기울어진 사각형이 보임 | rejected → 재생성 |
| ico-prismRay 2차 | 있음 | 512 × 512, 모서리 (8,3,15) | 불투명 | 큰 수정 결정, 배경 깨끗. `captures/ui_prism_check.png` | verified |
| 게임 적용 | — | — | — | HUD·카드·일시 정지·설정 화면 캡처 확인(`captures/my_art_hud.png`, `my_art_offer.png`, `art_pause_1280.png`, `manual_controls_v2.png`). 16개 파일 모두 HTTP 200(적용 에이전트 측정) | verified |

**마름모 맞춤 (2026-12-11)**: 아이콘은 마름모로 잘려 보이므로 정사각형 모서리까지 닿는 그림은 끝이 잘린다. 실측(밝기 110 초과를 주제로 봄, 1.00 = 마름모 가장자리) 결과 화염구 1.25, 서리 창 1.27, 연쇄 번개 1.20, 프리즘 광선 1.38로 넷이 잘렸고 나머지 여섯은 0.91~0.97로 틀에 닿았다. `tools/ui/fit_diamond.py`가 주제를 가운데로 옮기고 0.90 안에 들어오게 줄인 뒤(최소 배율 0.76), 줄어든 그림의 네모 가장자리를 배경에 녹이고, 그래도 가장자리에 닿는 부분(긴 광선)은 흐려지게 한다. 보정 후 10종 모두 0.88~0.96. 실제 주문 칸·카드 메달·일시 정지 목록 캡처로 확인(`captures/fit_hud_slots.png`, `fit_offer_pause.png`). **새 아이콘은 반드시 이 스크립트를 거쳐 `public/assets/ui/`에 넣는다.** 생성 지시에는 "주제를 중앙 마름모 안에, 네 모서리는 비움"을 넣는다(이 문구를 넣은 본 묶음 6종은 잘리지 않았고, 넣지 않은 후보 3종과 재생성본이 잘렸다).

적용 코드: `src/ui/art.ts`(아이콘이 있는 마법 id 목록 `SPELL_ART`, 미리 불러오기, 실패 시 예전 CSS/SVG로 대체).
생성 브리프: docs/game/codex-brief-ui-art-pilot.md (시험), codex-brief-ui-art-candidates.md (후보 3종), codex-brief-ui-art.md (본 묶음)
진화·융합 7종(브리프 `codex-brief-ui-art-evolved.md`): 원본 실측 0.86~0.89로 모두 마름모 안, 보정 도구가 5~24% 키워 0.90에 맞춤. `captures/ui_icon_evo_sheet.png`, 게임 화면 `captures/my_m2_hud_slots.png`.
M3 진화 7종(브리프 `codex-brief-ui-art-evolved2.md`): 원본 실측 0.79~0.87로 모두 마름모 안, 10~19% 키워 0.90에 맞춤. 원래 마법과 나란히 본 시트 `captures/ui_icon_evo2_sheet.png`. 공허의 장막·특이점은 그림이 어두워 48px에서 약함.
**형태 다양화 (2026-12-11, 사용자 지적)**: 아이콘 32종이 "색만 다른 같은 모양"이라는 지적을 받았다. 흑백 실루엣으로 보니 파도 4개, 소용돌이 3개, 고리·원반 6개였다(`captures/ui_icon_all_sheet.png`). 원인은 모든 아이콘에 "가운데에 둥글게 뭉쳐 그릴 것"을 요구한 지시문. 규칙을 바꿨다: **아이콘마다 고유한 소재와 실루엣 종류를 지정**하고(사물·구조물·손·도형 — 불기둥, 항아리, 화산, 혼천의, 눈 결정, 눈, 주먹과 채찍 등), 흑백 실루엣 시트에서 서로 구분되는지로 통과를 판정한다. 18종을 새 소재로 다시 그렸다(브리프 `codex-brief-ui-art-redesign-a/b/c.md`, 원본 `tools/ui/raw/final/icons5/`, 다시 뽑은 3종은 `icons6/`). 결과 `captures/ui_icon_all_sheet_v2.png`. **기준 정정 (같은 날, 사용자)**: "그 스킬의 이펙트나 특징이 잘 드러나면 된다. 형태가 다른 것과 비슷하면 안 되는 것은 아니다." 형태를 다르게 만드느라 효과 대신 비유(민들레, 눈, 눈 결정, 항아리, 주먹과 채찍 등)를 그린 9종을 게임 내 설명에 적힌 실제 동작으로 다시 그렸다(브리프 `codex-brief-ui-art-redesign-d.md`, 원본 `icons7/`, 결과 `captures/ui_icon_all_sheet_v3.png`). **아이콘 지시문은 그 마법이 실제로 하는 일(동작 파일·레벨 문구)에서 쓰고, 기운 덩어리와 이름 말장난을 피한다.** 실루엣 시트는 우연히 똑같아진 것을 걸러 내는 참고용이다. 대표 융합 8종의 첫 시안은 `icons4/`(일부 폐기).
남은 문제: 각인, 유물, 초상화는 아직 도형 아이콘. 융합 2·3차 33종은 아이콘 없음. 재사용 대기 중 어두워진 그림 아이콘은 예전 도형보다 덜 또렷함. `ui-noart` 대체 경로는 일부러 실패시켜 시험하지 않음. Codex는 백그라운드에서 `codex exec "<지시문>" < /dev/null`로 실행해야 한다(입력 대기로 멈춤).
