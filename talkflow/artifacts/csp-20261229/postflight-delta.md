<!-- 자동 생성: scripts/claude-collaboration-review.ps1 / postflight / 20261230-123613 / opus -->
# Claude Code postflight 검토

## 결론

P0·P1 모두 없습니다. 병합을 막을 사항은 없습니다.

- **지난 postflight의 P1은 해결됐습니다.** 그 P1은 "바뀐 시험(`simple-qa.mjs`)과 같은 뷰어 함수를 쓰는 기존 시험(`qa.mjs`)을 한 번도 실행하지 않았다"는 것이었습니다.
  - `legacy-viewer-assertions.mjs:16-22`는 `simple-qa.mjs:65`의 바뀐 판정 함수를 파일 원문에서 그대로 잘라 실행합니다.
  - `:27-35`는 `qa.mjs:151-160`의 뷰어 단언 묶음을 원문 그대로 실행합니다. 확인 항목은 8개 토픽, 관리자 버튼 없음, 가로 넘침 없음, 악성 markup(웹페이지 태그) 이스케이프입니다.
  - 결과는 7개 PASS입니다(`legacy-viewer-targeted-result.json:3-11`, 로그 1줄).
- **추출 실행 방식은 유효합니다.** `viewerHtml`(`app.js:1551-1575`)은 바깥 변수를 하나도 쓰지 않습니다. 그래서 빈 vm(격리된 실행 공간)에서 실행해도 실제 앱과 결과가 같습니다.
- **대체 자료도 형식이 맞습니다.** 기존 `qa.mjs`가 쓰는 샘플 토픽(`sample-topics.js:106-119`)은 `hook`·`smallTalk` 등을 가진 v2 형식이고, 대체 fixture(`viewer-baseline.json:8-47`)도 같은 형식입니다.
- **안내 문구 변경(`app.js:1572`)은 오류 처리(catch) 갈래 안에서만 바뀝니다.** 정상 렌더링 경로는 그대로입니다.
  - 앞선 CSP 시험은 `viewer-format-note` 클래스만 확인합니다(`csp-browser-qa.mjs:43,47`). 그래서 문구가 바뀌어도 기대가 깨지지 않습니다.
  - 입력 토픽은 `{...topic,date}` 사본으로 다뤄 원본을 바꾸지 않습니다(`app.js:1552`). 시험 `:38-39`도 이를 확인합니다.
- **배포 제외 확인.** `.vercelignore:19,22,23,27`이 `tmp/**`, `talkflow/*-qa.mjs`, `talkflow/qa.mjs`, `talkflow/artifacts/**`를 실제로 뺍니다. `.omo/**`(`:4`)도 빠집니다. 지난 검토의 "확인 못 함"은 이것으로 해소됐습니다.
- **해당 없음.** SQL·DB 함수·권한·동시성 변경이 없습니다. 그래서 MIGRATION-LEDGER 기준 적용된 마이그레이션 수정 여부와 `tests/sql/` 시나리오는 따질 대상이 없습니다. 시간대와 200명 규모 성능에 미치는 영향도 없습니다.
- **확인 못 함**
  - `app.js`의 실제 sha256이 `60410e1c…`인지는 읽기 전용 검토라 직접 계산하지 못했습니다.
  - carrier(검토용으로 옮겨 온 자료 묶음) 밖의 다른 QA 파일이 `viewerHtml`이나 옛 출력 문자열을 참조하는지는 보지 못했습니다. 패킷 56행은 두 파일뿐이라고 적고 있습니다.

## P0

없음

## P1

없음

## P2

**1. 배포 후 점검이 배포 정보 파일의 `aliases` 목록에 의존하고, 그 파일을 만드는 방법이 정해져 있지 않습니다**

- 근거:
  - `postdeploy-readonly.mjs:15-16`은 `tmp/csp-production-verified.json`을 읽습니다. 그리고 `sha`, `projectId`, `ownerId`, `target`, `state`, `aliases.includes('thebox-talkflow.vercel.app')`를 단언합니다.
  - 이 이름들은 Vercel API가 주는 원래 이름이 아닙니다(API는 `meta.githubCommitSha`, `readyState` 등을 씁니다). 누군가 따로 변환해 만든 파일인데, 그 변환 스크립트나 명령은 carrier에 없고 패킷 78행에도 "별도 CLI GET"이라고만 적혀 있습니다. 파일을 언제 만들었는지도 확인하지 않습니다.
  - 2026-11-05 홈페이지 기록에 같은 종류의 사고가 있습니다. Vercel v13 배포 정보의 `alias` 목록에 기본 주소가 더 이상 들어오지 않아 `includes` 검사가 매번 실패했습니다.
  - 파일 내용 비교는 지금도 `git show HEAD:<파일>` 기준입니다(`:26`). `expectedSha`가 아닙니다.
- 영향:
  - 정책은 정상인데 이 단언만 실패할 수 있습니다. 그러면 패킷 55행의 "문제를 관측하면 rollback(되돌리기)" 규칙과 겹쳐 필요 없는 되돌리기로 이어질 수 있습니다.
  - 반대로 파일을 손으로 만들었다면 증명력이 약합니다.
- 최소 수정안:
  - `:26`을 `git show ${expectedSha}:${path}`로 바꿉니다. 그러면 배포된 파일이 병합 커밋 내용과 같은지 바로 묶입니다.
  - alias 확인은 목록 대신 `vercel inspect thebox-talkflow.vercel.app`이 가리키는 배포 id가 `deployment.id`와 같은지로 합니다.
  - 메타 파일을 만드는 명령과 `createdAt`을 패킷에 적습니다.
  - 패킷에 한 줄 더 적습니다. "메타 파일·alias 단언 실패는 정책 문제가 아니므로 rollback 조건이 아니다. inspect로 먼저 확인한다."

**2. `accepted-summary.json`의 앱 해시가 시험을 돌린 시점의 해시가 아닙니다**

- 근거:
  - `accepted-summary.json:55`의 `appSha256`이 `65b16318…`에서 `60410e1c…`로 바뀌었습니다(diff 52-55행).
  - 그러나 같은 파일의 `ui`·`viewerMemberPrint` 묶음(`:41-42`)은 바뀌기 전 app.js(`65b16318…`)로 실행됐습니다. 각 결과 파일에는 자기 실행 때의 해시가 없습니다.
  - 지난 postflight 필수 검증 2번은 `65b16318…`과 같은지 확인하라고 했습니다.
- 영향:
  - 실제 차이는 catch 문구뿐이고 그 갈래는 표적 실행으로 확인됐습니다. 그래서 결과가 틀릴 위험은 낮습니다.
  - 다만 요약만 읽으면 34개 단언이 새 app.js로 돌았다고 오해할 수 있습니다. 이는 "성공으로 소급하지 않는다"는 패킷 원칙(56·80행)과 어긋납니다.
- 최소 수정안: 재실행은 필요 없습니다. 요약에 해시를 둘 다 남기고 차이를 한 줄로 적습니다.
  - `appSha256AtGroupRun: 65b16318…`
  - `appSha256Current: 60410e1c…`
  - "차이는 catch 문구만이며 `legacy-viewer-targeted-result.json`으로 확인함"

**3. 표적 실행의 대체 자료가 원래 시험보다 약합니다**

- 근거:
  - `legacy-viewer-assertions.mjs:24-25`는 짧은 합성 토픽 1건을 8번 복사해 `approvedMonth`로 넘깁니다. 원래 `qa.mjs`는 서로 다른 샘플 토픽 8건을 씁니다. 샘플 토픽에는 긴 `hook` 문장이 있습니다(`sample-topics.js:7,19`).
  - `:21-22`의 simple 판정도 `generated[0]` 대신 fixture로 실행됩니다.
- 영향:
  - "8개 토픽"과 "가로 넘침 없음" 단언이 원래보다 쉽게 통과합니다.
  - 긴 문자열 폭은 `result-viewer-member-print.json`의 375px 확인이 따로 덮고 있어서 회귀 공백은 작습니다.
- 최소 수정안: 다음에 이 스크립트를 고칠 때 바꿉니다. `sample-topics.js`는 데이터만 있고 통신이 없으니, `window` 대체물을 준 vm에서 불러 `TALKFLOW_SAMPLE_TOPICS`를 `approvedMonth`로 쓰면 됩니다. 이번 결과를 다시 돌릴 필요는 없습니다.

**4. 실제 폰트 출처 단언은 배포 뒤 처음 실행됩니다(기록만)**

- 근거:
  - `postdeploy-readonly.mjs:56,81`은 Google Fonts를 실제로 받아 `fonts.gstatic.com` 요청이 생겼는지 확인합니다. 이 방식은 배포 전에 한 번도 실행된 적이 없습니다.
  - 브라우저가 woff(폰트 파일)를 받지 않는 경우(글자 범위·캐시 등)에는 위반이 0건이어도 실패할 수 있습니다.
- 영향: 정책 문제가 아닌데 점검이 실패할 수 있습니다.
- 최소 수정안: 이 단언 하나만 실패하면 `violations`가 비어 있는지부터 봅니다. 비어 있으면 rollback하지 말고 기록만 합니다. 그 내용을 패킷에 적습니다.

**5. 이전 보류 사항은 그대로 유지합니다**

style `unsafe-inline` 허용, `img-src https:` 허용, 보고 수집 endpoint 생략, `app.js:448` poster 색상 후속은 패킷 81행대로 이번 delta에서 넓어지지 않았습니다.

## 필수 검증

1. 병합 직전에 다음을 확인합니다.
   - `gh pr view <번호> --json files,commits`에 `vercel.json`·`talkflow/app.js`·`talkflow/simple-qa.mjs`와 마지막 커밋이 들어 있는지
   - `app.js`의 sha256이 `60410e1c…`(`accepted-summary.json:55`, `client-inventory.json:17`)와 같은지
   - `git diff --check`가 통과하는지
2. 병합 직후 main의 Vercel 상태(`gh api repos/lccthebox/tools/commits/main/status`)가 success이고, description이 rate limit(배포 한도 거절)이 아닌지 봅니다.
3. P2-1의 메타 파일을 만드는 명령과 생성 시각을 남긴 뒤, `postdeploy-readonly.mjs <병합 SHA>`를 한 번만 실행합니다. 실패하면 rollback 전에 실패 줄이 어느 쪽인지부터 구분합니다.
   - 정책 문제: 헤더 불일치, `violations`나 `errors`가 있음, 화면 깨짐
   - 점검 자체 문제: 메타 파일·alias 단언, 폰트 요청 단언(P2-4)
4. 정책 문제가 확인되면 패킷 55행 순서를 따릅니다. 먼저 `dpl_A4p2YxEYYWWZMcBw5mVysM1hTxA7`로 `vercel rollback`을 하고, 그다음 되돌리는 PR을 만듭니다.
5. 이미 통과한 묶음(UI·부정 차단·생성·회원 진도·표적 legacy 7개)은 다시 돌리지 않습니다. P2-2의 요약 정정은 파일 기록만 고치면 됩니다.
