<!-- 자동 생성: scripts/claude-collaboration-review.ps1 / postflight / 20261216-204118 / opus -->
# Claude Code postflight 검토

## 결론
**P0·P1 차단 사항은 없습니다.** 이 판정은 직접 읽은 SQL 원문, 시험 파일, 증거 파일에 근거합니다. SQL 시험은 이번 검토에서 다시 돌리지 않았습니다(요청 범위대로).

- **이미 운영에 적용된 마이그레이션을 고쳤는지**
  - 변경 내용(`tmp/review-evidence/20261216-204118-postflight.diff`)은 새 파일 추가와 대장·대기 목록 한 줄씩 추가뿐입니다.
  - `20261202110000_talkflow_sensitive_rate_limits.sql`은 운영 기록이 있는 기존 파일을 바꾸지 않습니다. 가드(`migration:3-14`)는 새 스키마·함수가 이미 있으면 적용을 거절합니다.
- **운영 적용과 파일의 일치**
  - `tmp/production-catalog-after-user-apply.json:8`의 운영 함수 본문이 `migration:31-82`와 같습니다.
  - 같은 파일 `:9-37`에서 anon·authenticated는 실행 권한이 없고 service_role만 실행할 수 있습니다. RLS(행 단위 접근 제한)는 켜져 있고, 세 역할 모두 직접 권한(스키마 사용, 표 SELECT·INSERT·UPDATE·DELETE)이 없습니다.
  - anon 권한이 false이므로 PUBLIC(모든 역할 공통) 실행 권한도 없다고 볼 수 있습니다.
- **대기 목록 유지**
  - `scripts/run-sql-tests.js:111`은 기준 덤프에 적용 기록이 있는 파일을 건너뜁니다.
  - 그래서 운영에 적용된 뒤에도 이 파일이 `tests/sql/pending-migrations.txt`에 남아 있어도, 덤프를 새로 만들 때 가드 예외로 시험이 깨지지 않습니다. 목록 머리의 관례("기준 덤프 갱신 전까지 유지")와도 맞습니다.
- **DB 함수·권한·동시성 시험**
  - `tests/sql/218-talkflow-sensitive-rate-limit.test.sql`이 권한, 실제 역할 거절, 입력 검증, 5회·30회 한도, 거절해도 기간이 늘지 않음, 만료 뒤 초기화, 정리 상한 100개, 자기 줄 보존을 시험합니다.
  - `tests/sql/219-talkflow-sensitive-rate-concurrency.test.sql`은 두 연결 사이의 실제 잠금 대기, 10번 요청 중 5번만 허용, 잠긴 줄은 정리에서 건너뛰기를 시험합니다.
  - 219의 DB 이름 가드(`219:2`)는 공식 실행기 규칙(`run-sql-tests.js:137`)과 맞습니다.
- **로그인 문구 수정(tools 쪽 변경)**
  - `tmp/tools-login-delta-review.diff:11-17, 26`: 로그인 버튼 실패에만 `loginAttempt:true`를 넘겨 "다시 로그인" 안내를 보여 줍니다. 연결 시험·생성 경로는 기존의 "로그인은 유지" 안내 그대로입니다.
  - 그 경로들(`messages`)은 세션을 확인한 뒤에야 공유 제한을 부르므로, 503이 오면 로그인은 실제로 살아 있는 상태입니다. 안내가 맞습니다.
  - 모델 목록은 계약상 공유 제한을 쓰지 않으므로 `rate_limit_unavailable`이 오지 않습니다.
  - 서버 문구(`:60`)에서 "로그인 유지"라는 단정만 뺐습니다. 판정·카운터·시간·권한은 그대로입니다.
  - 기존 단위 시험에 이 문구를 확인하는 곳이 없어서(`tools-review-source.diff`에서 문구 검색 결과 없음), 다시 돌리지 않아도 깨질 위험이 없습니다.
- **나머지 관점**
  - 시간대: DB 시계(`clock_timestamp`)만 써서 문제없습니다.
  - 200명 규모 성능: 관리자 요청에만 걸리고, 만료 시각 색인과 한 번 100개 정리 상한이 있어 문제없습니다.
  - 실패 복구: 시간 초과·장애 때는 막는 쪽으로 503을 돌려주고, 거절 결과만 메모리에 기억합니다. 문제없습니다.

## P0
없음

## P1
없음

## P2
**1. 적용 대장과 대기 목록의 설명이 실제 운영 상태와 다름**
- 근거:
  - `docs/ai-collaboration/MIGRATION-LEDGER.md:3`(diff `:20-21`)에는 "운영 미적용"과 "독립 검토 완료·사용자 적용·읽기 확인 전 제품 배포 금지"가 적혀 있습니다.
  - `tests/sql/pending-migrations.txt:215` 주석도 "미적용, 독립 검토 대기"입니다.
  - 그런데 인계서 `TALKFLOW-SHARED-LIMITER-20261216.md:63`과 `tmp/production-apply-verification.json:2-10`은 사용자 적용 완료와 읽기 확인 PASS(적용 기록 1건, 본문 일치, 권한·RLS 확인)를 기록하고 있습니다.
- 영향:
  - 다음 세션이 이 대장을 보고 다시 적용을 요청하거나 tools 배포를 멈출 수 있습니다.
  - 가드가 다시 적용되는 것을 막으므로 데이터 위험은 없습니다. 다만 대장이 운영과 어긋나면 사람이 잘못 판단할 위험이 남습니다(과거 '적용 기록과 실제 반영 불일치' 사고와 같은 종류).
- 최소 수정안:
  - 대장 제목을 "(운영 적용 완료)"로 바꿉니다.
  - 본문에 사용자 적용과 `--read-only` 확인 결과(적용 기록 1건, `pg_get_functiondef` 일치, service_role만 실행 가능, RLS 켜짐, 직접 권한 0)와 확인 날짜를 적습니다.
  - 대기 목록 주석을 "운영 적용 확인(2026-12-16), 기준 덤프 갱신 전까지 유지"로 바꿉니다.
  - 커밋 전에 바꾼 줄이 이 항목뿐인지 `git diff --cached --stat`으로 봅니다.

**2. 로그인 503 시험이 받는 쪽 문구만 보고, 실제 서버 문구는 대조하지 않음**
- 근거: `tools-login-delta-review.diff:144`는 가짜 응답 문구를 시험이 직접 정합니다("요청 확인이 잠시 중단됐습니다…"). 실제 서버 문구(`:60`, "안전한 요청 확인을…")와는 다릅니다.
- 영향:
  - 화면은 서버 문구가 아니라 오류 종류(`type`)로 판단하므로 지금 판정은 맞습니다.
  - 다만 나중에 화면이 서버 문구를 보여 주도록 바뀌면, 그 회귀를 이 시험이 잡지 못합니다.
- 최소 수정안(선택): 가짜 응답 문구를 `shared-rate-limit.js`의 서버 문구와 같게 맞춥니다. 또는 시험이 "로그인은 유지"가 진단 영역에도 없음을 함께 확인하게 합니다. 기존 성공 시험은 다시 돌리지 않습니다.

**3. (보류 인정, 앞선 검토에서 이어짐) RPC 잠금 대기 상한 없음, IPv6 주소별로 따로 셈, 시험 번호 218·219 겹침**
- 근거: 인계서 `:52`, `:59`
- 판단: 보류 이유와 후속 조건(rate-v2)이 적혀 있습니다. 실패하더라도 더 허용하는 쪽으로 가지 않으므로 차단하지 않습니다.

## 필수 검증
1. **대장 정정 후 커밋 범위 확인**: P2-1 정정 뒤 `git diff --cached --stat`으로 이 작업의 파일만 들어갔는지 봅니다(새 SQL·시험·적용 파일, 문서, 대장 한 항목, 대기 목록 한 줄). 다른 세션의 스테이징이 섞이지 않았는지도 봅니다.
2. **운영 확인 범위**: `npm run db:status`(`--read-only`)에서 `20261202110000_talkflow_sensitive_rate_limits.sql`이 '운영 미적용' 목록에 더는 나오지 않는지 봅니다. 이번 검토에서는 **확인 못 함**입니다(증거 파일 `production-apply-verification.json`만 읽음).
3. **tools 배포 전 확인**: TalkFlow Vercel 운영 환경에 `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `TALKFLOW_SESSION_SECRET`, `VERCEL_ENV`가 있는지 값 말고 이름만 봅니다.
   - `SUPABASE_URL`은 `oualwikibctxvlscpuyn.supabase.co` 호스트와 정확히 같고 경로가 없어야 합니다.
   - 하나라도 맞지 않으면 관리자 로그인과 AI 생성이 모두 503으로 막힙니다(`tools-login-delta-review.diff:39-49`).
4. **tools 단일 PR 확인**: PR을 만들 때 `gh pr view <번호> --json files,commits`로 로그인 문구 수정 커밋과 `shared-rate-limit-browser-qa.mjs`의 `--login-only` 경로가 실제로 들어갔는지 봅니다. 병합 뒤에는 `git merge-base --is-ancestor <커밋> origin/main`으로 확인합니다.
5. **배포 뒤 확인**
   - 사용자가 직접 관리자 로그인을 한 번 합니다.
   - `--read-only`로 `talkflow_rate_private.buckets`의 줄 수를 environment별로만 셉니다(hash 값은 출력하지 않음). `production` 줄이 생겼는지 봅니다.
   - 503이 이어지면 이전 정상 배포로 되돌리고, SQL은 그대로 둡니다.
6. **다시 돌리지 않을 것**: 문구 수정 범위에서는 기존 SQL 218·219·001, 단위 시험, proxy QA, 연결 UI·초안 보존 브라우저 시험을 다시 돌릴 필요가 없습니다. 병합 뒤 정규 `verify:sql`이 실패하면 그때 멈춥니다.
