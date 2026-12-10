# 핸드오프 (HANDOFF)

작성: 2026-12-11 06:25 · 저장소: https://github.com/kimmokdong/migicablo (브랜치 `main`)

이 문서 하나만 읽고 작업을 이어받을 수 있게 쓴 안내입니다. 세부 내용은 각 문서로 연결합니다.

## 1. 지금 무엇을 만들고 있나
**ARCANE ASCENSION — 부서진 세계의 메아리.** 브라우저에서 도는 3D 마법 액션 로그라이트(Three.js, TypeScript, Vite).
세계는 하나이고 판마다 시드로 다시 만들어지며, 마법 5칸을 직접 조준해 쓰고, 마법을 Lv5까지 키워 진화·융합합니다.

- 플레이어용 설명: [`GAME_MANUAL.html`](GAME_MANUAL.html) — 게임이 **지금 실제로 어떻게 동작하는지**. 게임 데이터에서 생성합니다.
- 기획 원본: [`GAME_DESIGN.md`](GAME_DESIGN.md) — 맨 위 상자(조작 개편)가 그 아래의 "자동 시전" 서술보다 우선합니다.

## 2. 어디까지 왔나
전체 8단계 중 **2단계(한 판이 처음부터 끝까지 돌아감) 완료 + 조작 시제품 완료**, 사용자의 첫 직접 플레이를 기다리는 중입니다.

| 단계 | 내용 | 상태 |
|---|---|---|
| 0–1 | 엔진, 렌더, 지형, 에셋 파이프라인, 기획 문서 | 완료 |
| 2 | 타이틀 → 런 → 봉인 → 재앙 → 결과 한 바퀴 | 완료 (봇으로 승리까지 확인) |
| 조작 개편 | 수동 시전, 마나, 칸별 자동 시전, 키 설정, QA | 완료 — **사용자 플레이 대기** |
| 3 | 마법 시스템 확장 (전 마법 수동 설계, 진화·융합) | 4종 + 시작 마법만 설계 완료 |
| 4 | 콘텐츠 (융합 45종, 전설, 전용 연출) | 사용자 플레이 뒤 시작 |
| 5–8 | 환경 상호작용, 메타, 품질·QA, 배포 | 일부만 |

정확한 현황과 수치: [`CURRENT_STATE.md`](CURRENT_STATE.md) · 다음 작업: [`NEXT_TASKS.md`](NEXT_TASKS.md) · QA: [`QA_REPORT.md`](QA_REPORT.md) · 성능: [`PERFORMANCE_REPORT.md`](PERFORMANCE_REPORT.md)

## 3. 사용자가 내린 결정 (바꾸지 말 것)
1. **수동 시전** (2026-12-11): 자동 시전 뱀서류가 아니라 디아블로처럼 직접 조준. 주문 5칸 = 좌클릭 / 우클릭 / Q / E / R, 기본 공격 없음, 마나 있음, 적은 적게(평소 20~40마리), **칸별 자동 시전 켜기/끄기**(숫자 1~5). 스킬 트리는 넣지 않음.
2. **바닥** (2026-12-10): 풀·들꽃 없음. 크고 깔끔한 무늬, 자잘한 장식 금지.
3. **속도보다 완성도**: 에이전트는 소수만, 화면 캡처로 확인하며 다듬기.
4. **플레이 순서**: 조작 시제품을 사용자가 먼저 해 보고, 그 소감으로 3·4단계 방향을 정함. 그 전에 콘텐츠를 대량으로 만들지 않음.
5. **절대 깨지 않는 정체성**: 세계는 하나(맵 선택 없음) · 판마다 재구성 · 융합 = 새 동작 · 환경과 적이 마법 선택을 바꿈.
6. 제약: 유료 에셋·외부 AI 이미지/3D 서비스·실행 중 외부 API/CDN 금지. 에셋은 블렌더 스크립트와 코드로 직접 생성. 라이선스는 `THIRD_PARTY_NOTICES.md`.

## 4. 사용자에게 물어야 할 것 (플레이 후)
- 조준·시전 손맛이 맞는가, 직접 누르는 5칸이 많은가
- 칸별 자동 시전이 유용한가, 아니면 수동을 무의미하게 만드는가 (봇 기준: 전부 자동이 수동과 같거나 더 잘 버팀)
- 마나의 두 부류(연사형 0 / 마나형)가 읽히는가
- 순례 난이도의 적 밀도와 속도
- 화면 가독성 (예고 도형, 피해 숫자, 그림자, 후반 효과 과밀)

## 5. 실행
필요: Node 24, Chrome(캡처 도구가 설치된 Chrome을 씀). 블렌더는 3D 에셋을 다시 구울 때만.

```
npm install
npm run dev        # 개발 서버 http://127.0.0.1:5173/  (시험 장면: ?scene=art|lab|ui|audio|world)
npm run build      # 배포용: 개발 기능이 코드에서 빠짐
npm run build:qa   # 검증용: 개발 옵션·자동 조종·window.__dev 포함
npm run preview    # dist 를 http://127.0.0.1:4173/ 로 제공 (build 와 build:qa 가 같은 dist 를 씀)
npm test           # 62개
npm run manual     # docs/GAME_MANUAL.html 다시 생성
```

개발 옵션(개발 서버 또는 QA 빌드에서만): `?scene=game&dev=1&run=1&seed=<글자>&god=1&nospawn=1&mute=1&world=gen|arena&bot=kite|objective&speed=4&hide=ui,vfx,…`
콘솔: `window.__dev.sim.dev.grantSpell(id, lv)`, `spawnEnemy(type, x, z)`, `forceOffer('levelUp')`, `triggerBoss()`, `killAll()`.

## 6. 검증 도구
- 화면 캡처: `node tools/capture/capture.mjs --url "<url>" --out captures/x.png --w 1280 --h 720 --wait 6000 [--post "<캡처 전 실행할 JS, Promise 가능>"] [--perf 4000 --novsync true]`
- 봇: `npx tsx tools/sim/run.ts --seed a --bot kite|objective --cards balanced --minutes 21 --world gen --difficulty 0 [--god] [--autocast]` → `tools/sim/out/*.json`
- 진단: `tools/sim/_dbg_idle.ts`(가만히 있을 때 생존), `_dbg_boss.ts`, `_dbg_bulwark.ts`, `_dbg_spellrun.ts`, `diag_seal.ts`
- 설명서 화면: `node tools/docs/shots.mjs` (captures/ 의 PNG → docs/screenshots/manual_*.jpg)
- 저장소에 없는 것: `captures/`(작업용 캡처, QA 재현 스크립트 `captures/qa_controls/` 포함), `tools/sim/out/`, `tools/world/out/`, `docs/reference/`(비공개 컨셉 이미지). 다른 PC에서는 다시 만들어야 합니다.

## 7. 코드 지도
| 경로 | 내용 |
|---|---|
| `src/sim/` | 결정론적 시뮬레이션(60Hz 고정). 화면과 무관. 계약은 `src/sim/api.ts`, `docs/FX_CONTRACT.md` |
| `src/data/` | 순수 데이터: 마법(`spells/`, 수동 시전 프로필은 `spells/cast.ts`), 각인, 유물, 적, 감독(난이도·봉인·재앙), 밸런스, 반응 |
| `src/world/` | 시드 기반 월드 생성기 + 검증 |
| `src/render/` | 엔진, 하늘, 지형, 소품, 적·플레이어 렌더, 조준 표시 |
| `src/vfx/` | 입자·리본·데칼 프레임워크, 마법별 연출(`spells/`), 미등록 종류용 기본 연출(`spells/fallback.ts`) |
| `src/ui/` | DOM/CSS UI: HUD, 카드 화면, 메뉴, 일시 정지·설정 |
| `src/audio/` | Web Audio 합성 |
| `src/scenes/game.ts` | 게임 앱: 입력(조준·시전), 런 진행, 시뮬레이션 ↔ 화면 연결 |
| `src/core/bindings.ts` | 키 설정 |
| `src/i18n/ko.ts` | 게임 안의 모든 한국어 문구 |
| `tools/` | 캡처, 봇, 블렌더 스크립트, 텍스처 생성, 설명서 생성 |
| `tests/` | 시뮬레이션 테스트 |

## 8. 알아 둘 함정
- **입력**: 게임은 매 스텝 `InputState.cast`(눌린 칸 비트)를 보내야 합니다. 생략하면 시뮬레이션이 예전 자동 시전 모드로 돕니다(테스트·성능 시나리오가 이걸 씀).
- **연출 이름**: 시뮬레이션이 내는 `FxEntity.kind`와 VFX 등록 이름이 다르면 화면에 안 나옵니다. 기본 연출이 받아 주지만, 전용 연출을 만들 때는 이름을 맞추세요(서리 창이 이 문제로 안 보였음).
- **가산 혼합**: 가산 레이어는 알파 0, premultiplied ONE/ONE.
- **성능(ANGLE/D3D11)**: 큰 동적 인스턴스 버퍼는 매 드로우마다 재전송됩니다 → 입자는 2,048개 단위 페이지. three의 점광원 루프는 세기 0인 빛도 계산 → `patchLights()`. 셰이더는 런 로딩 때 `compileAsync`로 미리 컴파일.
- **봇 수치의 한계**: 봇은 예고를 완벽하게 피합니다. 보스·생존 수치는 사람 기준이 아닙니다.
- **카드 설명**: 범용 규칙으로 도는 마법의 설명 글은 예전 자동 시전 기준입니다. 그 마법을 수동용으로 설계할 때 `ko.ts`도 함께 고쳐야 합니다.
- **빌드 폴더 공유**: `build`와 `build:qa`가 같은 `dist`를 덮어씁니다. 사용자가 4173에서 플레이 중일 때 QA 빌드를 하면 플레이 중인 게임이 바뀝니다 — 캡처는 개발 서버(5173)로.
- **브라우저 창이 가려지면** 게임 루프가 느려집니다(버그 아님).

## 9. 저장소 관련 (2026-12-11 첫 푸시 때 한 일)
- 저장소가 공개라서 커밋 작성자 주소를 GitHub 비공개용 주소(`…+kimmokdong@users.noreply.github.com`)로 바꿨고, 이 저장소의 `git config user.email`도 그 주소입니다.
- 비공개 컨셉 이미지와 출력 폴더는 이력에서 뺐습니다. 원래 이력은 로컬 브랜치 `backup/original-local`에만 있습니다(푸시하지 말 것).
- 커밋 메시지 끝에는 `Co-Authored-By: Claude …` 줄을 붙입니다.

## 10. 작업 방식 (이 프로젝트에서 써 온 규칙)
- 사용자에게 하는 설명은 한국어, AI끼리의 지시문은 영어(게임 문구는 한국어 그대로 인용).
- 코딩은 원래 Codex 담당이지만 한도가 차서 Claude와 Claude 서브에이전트가 직접 합니다. 서브에이전트 결과는 그대로 믿지 않고 타입 검사·테스트·봇·화면 캡처로 다시 확인합니다.
- 파일 삭제는 영구 삭제 대신 휴지통으로.
- 검증하지 않은 것은 "확인 못 함"이라고 적습니다. `CURRENT_STATE.md`는 "직접 확인한 것 / 보고만 받은 것 / 안 된 것"을 나눠 씁니다.
- 시뮬레이션(`src/sim`, `src/data`)과 화면(`src/render`, `src/vfx`, `src/ui`, `src/scenes`)은 서로 다른 작업자가 동시에 건드리지 않게 나눕니다.

## 11. 바로 다음에 할 일
1. 사용자 플레이 소감 받기 (4장의 질문).
2. 소감에 따라 조작·마나·밀도 조정.
3. 나머지 기본 마법 6종을 수동 시전용으로 설계 (시전 방식, 마나 부류, 레벨별 동작, 카드 문구, 전용 연출) → 진화·융합 확장.
4. 보스 패턴 정리(예고 없는 접촉 피해, 3단계 패턴 겹침, 회전 광선), 후반 효과 밝기 예산, 일식 시간대 밝기.
자세한 목록은 [`NEXT_TASKS.md`](NEXT_TASKS.md).
