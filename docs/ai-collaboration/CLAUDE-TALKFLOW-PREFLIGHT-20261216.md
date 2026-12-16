<!-- 자동 생성: scripts/claude-collaboration-review.ps1 / preflight / 20261216-202704 / opus -->
# Claude Code preflight 검토

## 결론
마이그레이션 SQL과 적용 파일 자체에는 차단할 결함이 없습니다.
- 새 파일이고 운영에 아직 적용되지 않았습니다(MIGRATION-LEDGER에 '운영 미적용'으로 기록됨). 적용된 파일을 고친 곳은 없습니다.
- 줄바꿈은 LF만 있습니다. 적용 파일은 기록 확인과 객체 존재 확인, 두 겹으로 다시 적용을 막습니다.
- 권한(private 스키마·RLS·직접 권한 회수, service_role만 실행), 숫자 넘침을 막는 카운터, 거절해도 기간이 늘지 않는 점, SKIP LOCKED 정리, 원래 IP를 저장하지 않는 점 모두 인계서 계약과 맞습니다.

다만 **P1이 1건 있습니다.** 새 동시성 시험 219가 공식 SQL 시험 실행기(`npm run verify:sql`)에서 반드시 실패합니다. 이 상태로 병합되면 모든 세션의 SQL 검증이 막힙니다. 이 문제를 고치고 아래 필수 검증을 마치기 전에는 사용자에게 적용 파일을 넘기지 마세요.

이번 검토는 CRM 저장소의 SQL·시험·대장만 봤습니다. tools 저장소의 제품 코드는 이번 diff에 없어서 **확인 못 함**입니다.

## P0
없음

## P1
**1. 219 동시성 시험이 공식 실행기에서 항상 실패함 → `verify:sql` 전체가 막힘**
- 근거:
  - `tests/sql/219-talkflow-sensitive-rate-concurrency.test.sql:2`: DB 이름이 `^t_rate_extra_219_[0-9a-f]+$`가 아니면 `raise exception`을 냅니다.
  - `scripts/run-sql-tests.js:137`: 실행기는 시험 DB 이름을 `'t_' + 파일명`으로 만듭니다. 이 파일이면 `t_219_talkflow_sensitive_rate_concurrency_test_sql`이 되어 조건에 맞지 않습니다.
  - 그 결과 `:196` 줄에서 오류(ERROR)가 잡히고, `:199` 줄에서 파일 실패, `:210` 줄에서 `exit 1`로 끝납니다.
- 영향:
  - 병합되면 모든 세션의 `npm run verify:sql`이 실패합니다. 다른 작업의 배포 검증까지 막힙니다.
  - 인계서가 재사용한다고 적은 '219 실제 두 세션 경합 7건' 결과는 공식 실행기 밖에서 만든 별도 DB에서 나온 것입니다. 이 저장소의 공식 절차로는 한 번도 통과하지 않았습니다.
  - 따라서 동시성 회귀 방지가 문서상으로만 있고, 실제로는 공백입니다.
- 최소 수정안:
  - 2번째 줄 조건을 실행기가 만드는 이름을 받도록 바꿉니다. 예: `current_database() !~ '^t_219_talkflow_sensitive_rate_concurrency'`. 로컬 전용이라는 보호 의도는 그대로 유지됩니다(실행기는 로컬 Docker에서만 돕니다).
  - 접속은 다른 동시성 시험(117·132)과 같은 방식인 `test.connect()`(supabase_admin)를 쓰거나, 지금처럼 `user=postgres`가 로컬 이미지에서 접속되는지 확인합니다.
  - 고친 뒤 아래 '필수 검증' 1번으로 공식 실행기에서 한 번 통과시킵니다.

## P2
**1. 219의 `set local lock_timeout`이 실제로 적용되지 않음**
- 근거: `tests/sql/219-talkflow-sensitive-rate-concurrency.test.sql:32-34`. psql 자동 커밋 상태라 트랜잭션 밖에서 `SET LOCAL`을 쓰게 되고, 경고만 남기고 아무 효과가 없습니다.
- 영향: 나중에 SKIP LOCKED가 빠지는 회귀가 생기면, 시험이 '실패'로 끝나지 않고 다른 연결의 잠금을 무한히 기다리며 멈춥니다. 실행기는 경고(WARNING)를 실패로 세지도 않습니다.
- 최소 수정안: 33번째 줄 앞뒤를 `begin; set local lock_timeout='300ms'; … commit;`으로 감싸거나, `set lock_timeout='300ms'; … reset lock_timeout;`으로 바꿉니다.

**2. RPC에 잠금 대기 상한이 없음**
- 근거: `supabase/migrations/20261202110000_talkflow_sensitive_rate_limits.sql:37`. 함수 설정에는 `search_path`만 있습니다.
- 영향:
  - 제품은 2초 뒤 요청을 끊고 503을 보여 줍니다. 그래도 DB 쪽 문장은 잠금을 계속 기다렸다가 나중에 커밋할 수 있습니다.
  - 그러면 사용자가 거절당한 시도도 카운터에 더해질 수 있습니다(잠금을 거는 쪽으로만 틀리므로 안전 방향).
  - 관리자 규모에서는 확률이 낮습니다.
- 최소 수정안: 함수 설정에 `set lock_timeout = '1500ms'`를 더해, 대기 시간이 제품의 2초 제한보다 먼저 끝나게 합니다. 다만 이렇게 하면 12/2 기준 SQL과 바이트가 달라지므로, 넣을지는 구현 담당이 판단합니다. 보류한다면 그 이유를 인계서에 적습니다.

**3. 시험 번호 218·219가 기존 파일과 겹침**
- 근거: `tests/sql/218-academy-balance-extra-discount.test.sql`과 `tests/sql/219-recurring-task-carry-per-template.test.sql`이 이미 있습니다.
- 영향: 실행에는 문제가 없습니다(DB 이름이 서로 다름). 하지만 대장·재발 방지 기록에서 'SQL 시험 219'라고 부르면 어느 파일인지 헷갈립니다. 실제로 전역 기록에 '시험 219'가 반복 업무 시험으로 이미 쓰이고 있습니다.
- 최소 수정안: 비어 있는 번호(예: 226·227)로 파일 이름만 바꾸고, 대장과 인계서의 참조도 같이 고칩니다.

**4. '기존 성공 재사용'의 기준 DB가 지금과 다름**
- 근거: 인계서 18~21번째 줄. 218·219·001 결과는 12/2 기준 DB(ledger 308)에서 나왔습니다. 지금 `tests/sql/pending-migrations.txt`에는 12/2 이후 미적용 마이그레이션이 많이 늘었습니다.
- 영향: 새 객체는 다른 것과 분리돼 있어 위험은 낮습니다. 그래도 지금 main 기준으로는 확인되지 않았습니다.
- 최소 수정안: 전체 재실행이 아니라 아래 '필수 검증' 1번처럼 관련 파일만 골라 한 번 실행합니다. 사용자의 중복 검사 금지와 충돌하지 않습니다(기준 DB가 바뀌었으므로 중복이 아닙니다).

## 필수 검증
1. P1을 고친 뒤 현재 main 위에서 `npm run verify:sql -- talkflow` 한 번과 `npm run verify:sql -- 001-security` 한 번을 돌립니다. 218과 219가 모두 '통과'이고 오류 0건인지 원문 로그로 남깁니다. 전체 SQL 시험을 다시 돌리지는 않습니다.
2. 고친 마이그레이션이나 시험 파일이 바뀌면 `scripts/make-apply-file.js`로 적용 파일을 다시 만듭니다. 그다음 새 SHA256을 인계서에 갱신하고, 적용 파일 속 내용이 마이그레이션 원문과 같은지 대조합니다.
3. 사용자가 적용한 뒤에는 `--read-only` 조회로 다음을 확인합니다.
   - `conversation_schema_migrations`에 기록 1건
   - `pg_get_functiondef` 본문이 원문과 같은지
   - anon·authenticated에는 실행 권한이 없고 service_role에만 있는지
   - `talkflow_rate_private` 스키마·테이블에 외부 권한 0, RLS 켜짐
   
   이 확인 전에는 제품을 배포하지 않습니다.
4. postflight에는 tools 저장소의 제품 변경(`shared-rate-limit.js`, `login.js`·`messages.js`, app.js의 503 표시)을 반드시 포함합니다. 이번 preflight에서는 **확인 못 함**입니다. 특히 다음을 봅니다.
   - HMAC에 넣는 값에 `VERCEL_ENV`가 들어가는지, DB의 environment 검사값(`production|preview|development`)과 맞는지
   - 환경값이 없을 때 막는 쪽으로 동작하는지
   - 2초 제한 뒤 다시 시도하지 않는지
   - 인계서가 미완료로 적은 '생성 중 초안 보존' 표적 시험
