# 아르카노바 인수인계 · 새 PC에서 실행하고 Cloudflare에 배포하기

2026-12-27 · [kimmokdong/migicablo](https://github.com/kimmokdong/migicablo) · [main](https://github.com/kimmokdong/migicablo/tree/main) · [아르카노바 운영 서버](https://magica.maeum-signal-vote-game.workers.dev/)

오른손 상호작용과 스마트폰 조작을 포함한 `1fa160a` 위에 정화 점수제를 복구했다. 이전 순위 요청도 HTTP 200으로 빈 목록을 돌려주므로 응답 코드만으로는 확인할 수 없다. 세 부문의 이름과 기록, 시작 인증의 `rules: 1`을 함께 확인한다. [온라인 운영 안내](ONLINE.md)에 있는 점수제 SQL은 이미 적용됐다.

이어서 순위 복구판 `885325c`에 이전 시련·붕괴 난이도, 마법·각인·원소 반응, 석판과 공명 수정 보상, 도감과 서장 붕괴음을 합쳤다. 이 버전의 전투 저장 식별자는 `82a0d19028`이다. 직전 두 모바일판의 저장(`60e8819f62`, `cf2301ab6c`)은 처음 시작한 판의 필수 봉인 수와 순위 인증을 유지한다. 흡인석 3단계는 새 최고 단계인 2단계로 옮긴다. 시작 인증이 없었던 판은 개인 기록으로만 남는다.

## 1. 새 PC에서 시작

Git과 Node.js 24를 준비한다. 기존 PC에서 확인한 버전은 Node.js `24.18.0`, npm `11.16.0`이다. 아래는 처음 내려받을 때의 PowerShell 명령이다. 폴더명은 `magica`, GitHub 저장소명은 `migicablo`다.

```powershell
git clone https://github.com/kimmokdong/migicablo.git magica
Set-Location magica
git status -sb
git log -2 --oneline
npm ci
npm run dev
```

이미 복제한 PC라면 작업 폴더에서 `git status -sb`로 미저장 변경을 확인한다. 깨끗한 `main`에서 `git pull --ff-only origin main`으로 갱신한다. 배포할 커밋과 `origin/main`의 일치 여부는 `git rev-parse HEAD origin/main`으로 확인한다.

- 개발 서버는 [http://127.0.0.1:5173/](http://127.0.0.1:5173/)에서 연다. Google 로그인 복귀 주소와 일치하도록 호스트와 포트를 유지한다.
- 기존 PC의 `output/`에만 있는 시안, 전투 녹화, 비교 페이지와 테스트 로그는 GitHub에 없다. 게임에 쓰는 에셋은 `public/`에 있다. `node_modules/`와 `dist/`는 새로 생성한다.
- **게스트 진행은 브라우저와 접속 주소별로 저장된다.** 이전 PC의 진행을 옮기려면 원래 브라우저와 주소에서 Google 연동과 저장 성공을 먼저 확인한다. 새 PC에서는 같은 Google 계정으로 복원한다. Git 복제만으로 게스트 저장이 이동하지 않는다.

배포 전에는 개발 서버를 종료하거나 별도 터미널에서 다음을 실행한다.

```powershell
npm test
npm run build
npm run preview
```

`npm run build`가 타입 검사와 Vite 운영 빌드를 실행한다. Chrome이 있는 PC에서는 아래 명령으로 스마트폰 조작, 공개 순위와 이어하기를 확인한다. 테스트는 게스트로 진행하며 실제 순위에 기록을 제출하지 않는다. 개발 도구가 포함된 검증 빌드는 `dist` 밖에 둔다.

```powershell
npm run build:qa -- --outDir captures/qa-score
node tools/capture/mobile.mjs --qa captures/qa-score
node tools/capture/mobile.mjs --online
# 배포 후 운영 주소에서도 확인한다.
node tools/capture/mobile.mjs --online https://magica.maeum-signal-vote-game.workers.dev/
```

## 2. Cloudflare 재배포

저장소 루트에서 npm ci → npm run build → npx wrangler deploy 순서로 실행한다. wrangler.jsonc가 magica Worker에 dist/만 게시한다. 이번 배포는 Wrangler로 직접 진행했다. GitHub 자동 배포를 연결할 경우 권장값은 다음과 같다.

| 항목 | 권장값 |
| --- | --- |
| GitHub 저장소 / 운영 브랜치 | `kimmokdong/migicablo` / `main` |
| 루트 | 저장소 최상위, `package.json`이 있는 곳 |
| [빌드 환경](https://developers.cloudflare.com/workers/ci-cd/builds/build-image/) | `NODE_VERSION=24.18.0` |
| 빌드 명령 | `npm run build` |
| 배포 명령 | `npx wrangler deploy` |
| 공개 파일 | `dist/` 안의 내용만. `vite.config.ts`의 `base`는 `./` |


## 3. Google 연동과 랭킹 유지

- **기존 Supabase의 todayAI 프로젝트를 유지한다.** 프로젝트 ID는 `byakdxflhsgbcjgialkx`다. 아르카노바는 `magica` 스키마와 전용 세션 키를 쓴다. [운영 구조와 동기화 규칙](ONLINE.md)을 참고한다.
- [로그인 URL 설정](https://supabase.com/dashboard/project/byakdxflhsgbcjgialkx/auth/url-configuration)의 **Redirect URLs**에 [운영 주소](https://magica.maeum-signal-vote-game.workers.dev/)를 추가했다. [로그인 코드](../src/ui/cloud.ts)는 `location.origin + location.pathname`으로 돌아온다. todayAI의 **Site URL**, 기존 복귀 주소와 로컬 주소는 유지한다. 도메인이 추가되면 실제로 로그인에 쓰는 주소만 각각 허용한다.
- Google의 승인된 리디렉션 URI는 기존 `https://byakdxflhsgbcjgialkx.supabase.co/auth/v1/callback`을 유지한다. 브라우저용 Supabase URL과 공개 키의 기본값은 이미 코드에 있다. 별도 설정이 필요할 때만 `VITE_SUPABASE_URL`과 `VITE_SUPABASE_PUBLISHABLE_KEY`를 함께 지정한다. 서비스 역할 키, Google 비밀 키, 배포 토큰은 클라이언트와 저장소에 넣지 않는다.
- **DB 마이그레이션은 이미 적용됐다.** 서버 이력은 `20261214132021_magica_cloud_rankings`, [저장소 SQL](../supabase/migrations/20261214125729_magica_cloud_rankings.sql)의 버전은 `20261214125729`다. 이번 정적 배포에는 SQL 실행이 필요 없다. 이후 DB 변경 때 두 이력과 실제 스키마를 먼저 대조한다. 기존 SQL은 스키마 생성으로 시작하므로 그대로 재실행하지 않는다.

## 4. 운영 검증과 게임 작업 맥락

- [ ] 새 브라우저에서 로그인 없이 성역과 전투에 진입한다. 도감의 몬스터 이미지, 음향, 3D 모델이 뜨고 개발용 F2 패널은 열리지 않는지 확인한다.
- [ ] Google 로그인 후 같은 운영 주소로 복귀하고 새로고침 후에도 로그인과 저장이 유지되는지 본다.
- [ ] 다른 브라우저에서 같은 계정의 진행을 복원하고 로그아웃 후 게스트 기록을 확인한다. 운영 순위에 가짜 기록은 올리지 않는다.
- [x] 운영 URL, 배포 커밋, 검증 결과를 이 문서와 [ONLINE.md](ONLINE.md)에 반영한다. 로그인과 기기 간 복원은 운영 환경에서 아직 검증하지 않았다.

마지막 게임 변경에는 마법·각인 조정, 반응별 피해 분석, 미니맵과 봉인 안내, 몬스터 도감, 랭킹, 보스 결계 확대가 포함됐다. 보스는 **움직이는 신체 부위를 보고 각기 다른 방식으로 회피할 수 있는지**가 핵심이다. 개발 서버의 F2 고유기 연습에서 확인한다.

| 재앙 | 고유 공격에서 확인할 점 |
| --- | --- |
| 부서진 세계의 수호자 | 공전하는 수정 안쪽으로 파고들 수 있는가 |
| 폭주하는 태양 | 날개를 접은 뒤 급강하할 때 옆으로 피할 수 있는가 |
| 차원 붕괴 | 양손이 닫히기 전에 앞뒤로 대시해 빠져나갈 수 있는가 |
| 원소 폭주 기관 | 피스톤 조준이 잠긴 뒤 옆으로 피하고, 집게는 안쪽으로 피할 수 있는가 |

[공격 판정](../src/sim/bossStrike.ts) · [패턴과 피해 배율](../src/data/calamities.ts) · [재앙 테스트](../tests/calamities.test.ts) · [저장·랭킹 테스트](../tests/magicaCloud.test.ts)

보스 압박 비교는 `node --import tsx tools/sim/calamityTrial.ts 10 0`으로 다시 돌릴 수 있다. 피격 후 체력을 복구하는 단독전이므로 실제 승률이나 플레이어 체감 난이도는 별도로 확인한다.
