# 현재 상태 (2026-12-10, Phase 0 진행 중 중단)

사용량 한도 도달로 Phase 0 도중에 멈췄다. 아래에서 그대로 이어서 시작하면 된다.

## 확인된 개발 환경
- Node 24.18 / npm 11.16 / Git 2.54 / Python 3.14.5 / ffmpeg 있음 / Chrome 설치됨
- Blender 5.2.2 LTS: `C:\Program Files\Blender Foundation\Blender 5.2\blender.exe` (PATH에 없음, 헤드리스 CLI로 사용. Blender MCP 애드온은 연결 안 됨)
- GPU Radeon RX 6750 XT, Ryzen 5 5600, RAM 32GB
- Codex CLI 0.170 설치돼 있으나 **사용량 한도 소진** → 구현은 Claude(및 Claude 서브에이전트)가 직접 한다
- npm 최신 버전(조사 시점): three 0.187.0, @types/three 0.187.0, postprocessing 6.39.6(three < 0.188 지원), three.quarks 0.18.0, vite 8.4.2, typescript 7.0.2, playwright 1.65.2, three-mesh-bvh 0.10.1, n8ao 2.1.1

## 완료된 것
- `git init` (커밋은 아직 없음)
- 문서: `docs/GAME_DESIGN.md`(기획 핵심), `docs/ART_DIRECTION.md`(아트 디렉션)
- 콘셉트 이미지 보관: `docs/reference/concept_dusk_ruins.webp` (참고용, 게임에 삽입 금지)
- 골격 파일: `package.json`(버전 고정), `tsconfig.json`, `vite.config.ts`(상대 경로 정적 빌드), `.gitignore`, `.claude/launch.json`(미리보기 이름 `magica-dev`, 포트 5173)

## 아직 안 된 것
- `npm install` 미실행, `index.html`·`src/` 코드 없음 → 게임은 아직 실행되지 않는다
- 조사 에이전트 4개(레퍼런스 게임 / 렌더링·VFX 오픈소스 / 월드 생성·Blender 파이프라인 / 엔진·성능·오디오)를 띄웠으나
  결과를 받기 전에 중단됨. `docs/research/` 에 파일이 있으면 그것부터 읽고, 없으면 조사를 다시 돌린다
- TECHNICAL_DESIGN, SPELL_DATABASE, ENEMY_DATABASE, WORLD_GENERATION 등 나머지 문서 미작성
- Blender 에셋, 렌더러, VFX, 게임 로직, UI, 사운드 전부 미착수

## 다음 작업 (순서대로)
1. `docs/research/*.md` 확인(없으면 재조사) → `OPEN_SOURCE_RESEARCH.md`, `TECHNICAL_DESIGN.md` 확정
   - 잠정 결정: three 0.187 WebGLRenderer + postprocessing 6.39.6, 커스텀 GLSL VFX, 로직(sim)/렌더 분리, 시드 난수 스트림 분리
2. `npm install` → `index.html` + `src/main.ts` 최소 렌더 루프 → 내장 브라우저(`magica-dev`)와 Playwright 캡처가 GPU로 도는지 확인
3. Blender 헤드리스 파이프라인(`tools/blender/`): 타일형 석재·풀 PBR 텍스처 베이크, 기둥·아치·성벽·수정·섬 모듈, 플레이어, 적 3종, 골렘 → GLB + 미리보기 렌더 검수
4. Phase 1 아트 품질 증명 장면(황혼 유적 + 플레이어 + 적 + 지옥불 토네이도 + HUD) → 캡처해서 콘셉트 이미지와 비교·반복 개선
5. 이후 `docs/GAME_DESIGN.md` 의 Phase 2~8 순서대로 진행
