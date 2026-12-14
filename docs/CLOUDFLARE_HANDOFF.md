# 마기카 인수인계 · 새 PC에서 실행하고 Cloudflare에 배포하기

2026-12-15 · [kimmokdong/migicablo](https://github.com/kimmokdong/migicablo) · `main` · [게임 코드 기준 210732f](https://github.com/kimmokdong/migicablo/commit/210732fc0c521d19c3fa907b496f33f08be77842)

**다음 작업은 Cloudflare에 게임을 배포하고, 운영 주소에서 Google 연동과 명예의 전당을 확인하는 것이다.** 게임 코드는 GitHub에 푸시했다. 이 작업에서 Cloudflare 프로젝트 생성, 저장소 연결, 운영 배포, DNS 변경은 하지 않았다. 운영 주소는 아직 미정이다.

새 PC에서 저장소를 연 뒤 아래 문장으로 작업을 이어갈 수 있다.

> `docs/CLOUDFLARE_HANDOFF.md`를 읽고 최신 main을 확인한 뒤 마기카를 Cloudflare에 배포해 줘. 기존 todayAI 설정을 유지하고 운영 주소의 Google 로그인 복귀와 게스트 랭킹 조회까지 확인해 줘. 실제 배포 주소와 검증 결과를 알려 줘.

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

이미 복제한 PC라면 작업 폴더에서 `git status -sb`로 미저장 변경을 확인한다. 깨끗한 `main`에서 `git pull --ff-only origin main`으로 갱신한다. 문서 커밋도 있으므로 `210732f`로 되돌릴 필요는 없다.

- 개발 서버는 [http://127.0.0.1:5173/](http://127.0.0.1:5173/)에서 연다. Google 로그인 복귀 주소와 일치하도록 호스트와 포트를 유지한다.
- 기존 PC의 `output/`에만 있는 시안, 전투 녹화, 비교 페이지와 테스트 로그는 GitHub에 없다. 게임에 쓰는 에셋은 `public/`에 있다. `node_modules/`와 `dist/`는 새로 생성한다.
- **게스트 진행은 브라우저와 접속 주소별로 저장된다.** 이전 PC의 진행을 옮기려면 원래 브라우저와 주소에서 Google 연동과 저장 성공을 먼저 확인한다. 새 PC에서는 같은 Google 계정으로 복원한다. Git 복제만으로 게스트 저장이 이동하지 않는다.

배포 전에는 개발 서버를 종료하거나 별도 터미널에서 다음을 실행한다.

```powershell
npm test
npm run build
npm run preview
```

`210732f`의 추적 파일만 별도 폴더에 풀어 `npm ci`, 운영 빌드, 테스트 442개 통과를 확인했다. [미리보기](http://127.0.0.1:4173/)는 정적 파일 점검용이다. 이 주소의 Google 로그인은 검증하지 않았다. `npm run build`가 타입 검사와 Vite 빌드를 실행한다. `build:qa`에는 F2 개발 도구가 포함되므로 운영에 올리지 않는다.

## 2. Cloudflare에서 이어서 할 일

사용자가 결정한 플랫폼은 **Cloudflare**다. 아래는 권장 구성이다. 기존 Netlify 프로젝트는 건드리지 않았고 마기카를 새로 올리지도 않았다. Netlify 커넥터 인증을 다시 시도할 필요가 없다.

1. [Cloudflare 대시보드](https://dash.cloudflare.com/)의 Workers & Pages에서 해당 저장소나 도메인에 연결된 기존 프로젝트가 있는지 확인한다. 연결이 있으면 그 설정을 먼저 확인한다.
2. 신규 구성이라면 [Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/)와 [Workers Builds의 GitHub 연동](https://developers.cloudflare.com/workers/ci-cd/builds/git-integration/github-integration/)을 권장한다. Three.js와 Vite가 만든 정적 파일을 제공하고 인증과 랭킹은 기존 Supabase에서 처리한다.
3. 배포 작업을 시작할 때 Wrangler를 개발 의존성으로 추가하고 설정을 커밋한다. 아래는 **아직 저장소에 적용하지 않은 예시**다. `name`은 선택한 Worker 이름으로 맞추고 `compatibility_date`는 설정 시점에 검토한다.

```powershell
npm install --save-dev wrangler
```

저장소 루트의 `wrangler.jsonc` 예시

```json
{
  "name": "magica",
  "compatibility_date": "2026-12-15",
  "assets": { "directory": "./dist" }
}
```

4. [빌드 설정](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/)에서 아래 값을 확인한다. 운영 브랜치 자동 배포를 켜면 이후 `main`에 푸시할 때마다 배포가 실행될 수 있다.

| 항목 | 권장값 |
| --- | --- |
| GitHub 저장소 / 운영 브랜치 | `kimmokdong/migicablo` / `main` |
| 루트 | 저장소 최상위, `package.json`이 있는 곳 |
| [빌드 환경](https://developers.cloudflare.com/workers/ci-cd/builds/build-image/) | `NODE_VERSION=24.18.0` |
| 빌드 명령 | `npm run build` |
| 배포 명령 | `npx wrangler deploy` |
| 공개 파일 | `dist/` 안의 내용만. `vite.config.ts`의 `base`는 `./` |

5. 배포 로그의 커밋과 실제 운영 URL을 기록한다. 사이트 루트에서 접속해 게임을 확인한 후 아래 로그인 설정을 마친다.

## 3. Google 연동과 랭킹 유지

- **기존 Supabase의 todayAI 프로젝트를 유지한다.** 프로젝트 ID는 `byakdxflhsgbcjgialkx`다. 마기카는 `magica` 스키마와 전용 세션 키를 쓴다. [운영 구조와 동기화 규칙](ONLINE.md)을 참고한다.
- [로그인 URL 설정](https://supabase.com/dashboard/project/byakdxflhsgbcjgialkx/auth/url-configuration)의 **Redirect URLs**에 실제 운영 주소를 끝의 `/`까지 포함해 추가한다. [로그인 코드](../src/ui/cloud.ts)는 `location.origin + location.pathname`으로 돌아온다. todayAI의 **Site URL**, 기존 복귀 주소와 로컬 주소는 유지한다. 도메인이 추가되면 실제로 로그인에 쓰는 주소만 각각 허용한다.
- Google의 승인된 리디렉션 URI는 기존 `https://byakdxflhsgbcjgialkx.supabase.co/auth/v1/callback`을 유지한다. 브라우저용 Supabase URL과 공개 키의 기본값은 이미 코드에 있다. 별도 설정이 필요할 때만 `VITE_SUPABASE_URL`과 `VITE_SUPABASE_PUBLISHABLE_KEY`를 함께 지정한다. 서비스 역할 키, Google 비밀 키, 배포 토큰은 클라이언트와 저장소에 넣지 않는다.
- **DB 마이그레이션은 이미 적용됐다.** 서버 이력은 `20261214132021_magica_cloud_rankings`, [저장소 SQL](../supabase/migrations/20261214125729_magica_cloud_rankings.sql)의 버전은 `20261214125729`다. 이번 정적 배포에는 SQL 실행이 필요 없다. 이후 DB 변경 때 두 이력과 실제 스키마를 먼저 대조한다. 기존 SQL은 스키마 생성으로 시작하므로 그대로 재실행하지 않는다.

## 4. 운영 검증과 게임 작업 맥락

- [ ] 새 브라우저에서 로그인 없이 성역과 전투에 진입한다. 도감의 몬스터 이미지, 음향, 3D 모델이 뜨고 개발용 F2 패널은 열리지 않는지 확인한다.
- [ ] 성역 → 명예의 전당에서 게스트로 순위를 조회한다. Google 로그인 후 같은 운영 주소로 복귀하고 새로고침 후에도 로그인과 저장이 유지되는지 본다.
- [ ] 다른 브라우저에서 같은 계정의 진행을 복원하고 로그아웃 후 게스트 기록을 확인한다. 운영 순위에 가짜 기록은 올리지 않는다.
- [ ] 운영 URL, 배포 커밋, 검증 결과를 이 문서와 [ONLINE.md](ONLINE.md)에 반영한다. 로그인과 기기 간 복원은 운영 환경에서 아직 검증하지 않았다.

마지막 게임 변경에는 마법·각인 조정, 반응별 피해 분석, 미니맵과 봉인 안내, 몬스터 도감, 랭킹, 보스 결계 확대가 포함됐다. 보스는 **움직이는 신체 부위를 보고 각기 다른 방식으로 회피할 수 있는지**가 핵심이다. 개발 서버의 F2 고유기 연습에서 확인한다.

| 재앙 | 고유 공격에서 확인할 점 |
| --- | --- |
| 부서진 세계의 수호자 | 공전하는 수정 안쪽으로 파고들 수 있는가 |
| 폭주하는 태양 | 날개를 접은 뒤 급강하할 때 옆으로 피할 수 있는가 |
| 차원 붕괴 | 양손이 닫히기 전에 앞뒤로 대시해 빠져나갈 수 있는가 |
| 원소 폭주 기관 | 피스톤 조준이 잠긴 뒤 옆으로 피하고, 집게는 안쪽으로 피할 수 있는가 |

[공격 판정](../src/sim/bossStrike.ts) · [패턴과 피해 배율](../src/data/calamities.ts) · [재앙 테스트](../tests/calamities.test.ts) · [저장·랭킹 테스트](../tests/magicaCloud.test.ts)

보스 압박 비교는 `node --import tsx tools/sim/calamityTrial.ts 10 0`으로 다시 돌릴 수 있다. 피격 후 체력을 복구하는 단독전이므로 실제 승률이나 플레이어 체감 난이도는 별도로 확인한다.
