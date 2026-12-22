# 명예의 전당과 Google 연동

## 운영 설정

- `src/ui/cloud.ts`는 브라우저 공개용 Supabase 키를 사용한다. 다른 프로젝트에서는 `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`를 함께 지정하고 `supabase/migrations`의 SQL을 적용한다. 서비스 역할 키와 Google 비밀 키는 게임에 넣지 않는다.
- 현재 서버는 김목동 조직의 todayAI 프로젝트다. 기존 [Google 로그인 제공자](https://supabase.com/dashboard/project/byakdxflhsgbcjgialkx/auth/providers)를 공유한다. 아르카노바 전용 Google Cloud 프로젝트는 사용하지 않는다. Google의 승인된 리디렉션 URI는 `https://byakdxflhsgbcjgialkx.supabase.co/auth/v1/callback`이다.
- [URL 설정](https://supabase.com/dashboard/project/byakdxflhsgbcjgialkx/auth/url-configuration)의 Redirect URLs에 `http://127.0.0.1:5173/`를 등록했다. 2026-12-15에 [아르카노바](https://magica.maeum-signal-vote-game.workers.dev/) 운영 주소를 추가했다. 게임 기준 커밋은 47e53b0이며 게스트 랭킹 조회는 HTTP 200으로 확인했다. todayAI의 기본 Site URL과 기존 콜백은 유지한다.
- 두 서비스는 인증 계정과 서버 자원을 공유한다. 게임은 별도의 로그인 세션 키를 사용하며 `magica.players`, `magica.best`, `magica.signing`에만 게임 데이터를 저장한다. todayAI 게시물과 프로필을 게임에 가져오지 않는다. 공용 인증 계정을 삭제하면 연결된 아르카노바 진행 데이터와 기록도 함께 삭제된다.
- 공식 문서는 [Google 로그인](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)과 [로그인 복귀 주소](https://supabase.com/docs/guides/auth/redirect-urls)를 참고한다.

## 저장과 순위

- 성역에서 명예의 전당을 연다. 게스트도 순위표와 빌드를 볼 수 있다. 로그인은 같은 탭에서 진행한다. 첫 연동 시 닉네임을 등록하면 해당 기기의 진행 상황을 백업하고 대기 중인 기록을 등록한다.
- 기기별 조작과 그래픽 설정, 진행 중인 전투는 전송하지 않는다. 진행 중인 전투는 이 기기의 브라우저에만 저장되어 같은 기기에서만 이어할 수 있다. 게임 시작 시 최신 저장을 읽고 전투 종료와 거점의 영구 성장 변경 때 저장한다. 오프라인 변경이 있으면 연결 복구 또는 재접속 때 재시도한다. 동시에 다른 기기에서 저장하면 자동 덮어쓰기를 중단하고 한쪽 기록을 선택한다. 게스트 원본과 계정별 로컬 저장은 구분한다.
- 난이도별 최단 정화 기록 한 개를 남긴다. 동일 시간은 먼저 등록한 순서다. 상위 50명과 내 앞뒤 두 명을 조회하며 목록은 최대 5분간 캐시한다. 새로고침으로 즉시 조회할 수 있다.
- 일반 모험 시작 시 서버가 시드, 난이도, 시작 시각, 난수에 서명한다. 승리한 판만 제출하며 등록 대기 기록은 같은 탭에서 시작 후 24시간까지 유효하다. 전시장, 자동 플레이, 테스트 설정을 연 판과 오프라인 시작은 랭킹에서 제외한다.
- 서버가 서명과 시간, 수치 범위를 확인한다. 전투는 브라우저에서 실행되므로 조작된 클라이언트를 완전히 판별할 수 없다. 상품이 걸린 대회에는 서버 재현 검증이 추가로 필요하다.

## 시즌과 관리자 운영

- 아르카노바의 Google 계정 UID를 확인한 DB 운영자가 `magica.admins`에 등록한다. 성역의 관리자 버튼은 서버 확인 후 표시한다. 권한을 변경하면 새로고침한다. 게임에서는 관리자를 추가할 수 없다.
- 가입 인원은 닉네임 등록자, 플레이 인원은 모험 횟수가 저장된 계정이다. 게스트는 집계하지 않는다. 등록 제한은 새 순위 제출만 차단한다. 기존 순위는 개별 삭제할 수 있다.
- 난이도별 또는 전체 초기화는 현재 시즌 번호를 유지한다. 시즌 종료는 해당 시점의 순위 전체를 보관하고 다음 시즌을 연다. 명예의 전당에서 지난 시즌 난이도별 상위 50명을 볼 수 있다. 초기화나 시즌 전환 전에 시작한 해당 모험의 순위는 등록되지 않는다.
- 관리 이력은 `magica.events`, 비공개 원본은 `magica.archive`에 남는다. 복구 요청 시 이벤트 번호와 시즌, 대상 난이도를 대조하고 새 기록과 충돌 여부를 확인한 뒤 DB 운영자가 복구한다. 게임에 일괄 복구 또는 개인 성장 초기화 기능은 없다.
- 기존 계정 처리 함수는 `magica.account_core`로 이름을 변경하고 직접 호출을 차단했다. 운영 이력은 `20261215005444_magica_admin`이다. 기존 첫 마이그레이션의 로컬 번호와 서버 번호 차이는 [배포 안내](CLOUDFLARE_HANDOFF.md)를 참고한다.

## 검증

`node --import tsx --test tests/magicaCloud.test.ts`로 임시 PostgreSQL에서 접근 권한, 기록 갱신, 기기별 복원과 충돌을 검사한다. 실제 로그인 점검은 게스트에서 시작해 Google 연동, 닉네임 등록, 다른 브라우저에서 같은 계정으로 복원, 로그아웃 시 게스트 원본 유지 순으로 확인한다. 실제 순위에 가상 기록을 올리지 않는다.
