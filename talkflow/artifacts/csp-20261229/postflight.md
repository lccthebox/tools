<!-- 자동 생성: scripts/claude-collaboration-review.ps1 / postflight / 20261230-122924 / opus -->
# Claude Code postflight 검토

## 결론

차단할 문제(P0)는 없습니다. P1이 1건 있습니다. 바뀐 시험 파일을 실제로 한 번도 실행하지 않았고, 같은 뷰어 함수를 쓰는 기존 시험 `qa.mjs`의 결과도 확인되지 않았습니다. 이 저장소는 병합이 곧 운영 배포이므로, 이 1건을 해결한 뒤 병합하는 것이 맞습니다.

- **CSP(브라우저가 허용하는 자원 출처 규칙) 헤더**
  - `vercel.json:25`에 강제 정책이 하나만 있습니다.
  - 예전의 넓은 report-only(위반을 막지 않고 기록만 하는 방식) 헤더는 지워졌습니다.
  - `object-src`·`base-uri`·`frame-ancestors`도 그 한 줄에 합쳐졌습니다. preflight P2-4가 반영됐습니다.
- **브라우저 통신**: `connect-src`(브라우저가 접속할 수 있는 주소)는 같은 사이트와 `https://api.github.com`뿐입니다. 정적 목록(`client-inventory.json`)과 제가 직접 찾아본 결과가 같습니다. `fetch`는 `app.js:19`, `member.js:10-11`, `talkflow-ai-client.js:10`에만 있습니다. 나머지 https 주소는 폰트 링크, 출처 표시용 글자, schema 이름입니다.
- **preflight P1-1(뷰어 오류가 Gist 백업까지 막는 문제)**: 해결됐습니다.
  - 토픽마다 `try/catch`로 따로 그립니다(`app.js:1570-1573`).
  - Gist에 보낼 파일 묶음(`files`)을 만드는 부분이 `try` 안으로 들어갔습니다(`app.js:1586-1587`).
  - 형식이 섞이거나 깨진 토픽이 있는 달에도 JSON 백업과 뷰어 파일이 모두 만들어지는지 시험이 확인합니다(`csp-browser-qa.mjs:42-47`).
- **preflight P1-2(차단될 것이 없다는 근거 부족)**: 해결됐습니다.
  - 운영에 올라가는 js 11개 전체를 정적으로 훑었습니다.
  - 실제 `index.html`·`member.html`에 강제 헤더를 붙여 관리자·회원·인쇄 흐름을 돌렸고, 정책 위반은 0건이었습니다.
- **해당 없음**
  - SQL·DB 함수·권한·동시성 변경이 없습니다(`MIGRATION-LEDGER.md:1`). 그래서 적용된 마이그레이션을 고쳤는지, `tests/sql/` 시나리오가 필요한지는 따질 것이 없습니다.
  - 시간대와 200명 규모 성능에 미치는 영향도 없습니다. 뷰어 HTML은 관리자 화면에서 한 달치(수십 건)만 만들고, 회원 화면은 헤더만 바뀝니다.
- **확인 못 함**
  - `talkflow/qa.mjs`는 검토 자료에 없습니다.
  - `.vercelignore`와 talkflow 아래의 다른 HTML 페이지가 있는지 보지 못했습니다.
  - `app.js`의 실제 해시가 `accepted-summary.json`의 `appSha256`과 같은지 직접 계산하지 못했습니다(읽기 전용 검토라 명령을 실행하지 않음).

## P0

없음

## P1

**1. 바뀐 시험과 같은 함수를 쓰는 기존 시험이 실행되지 않았습니다**

- 근거:
  - `simple-qa.mjs:66`: 기대값을 `"session1.easyTalk"`에서 `"EASY TALK"`로 바꿨습니다. 그런데 `accepted-summary.json:47`에는 문법 검사(`staticSyntax`)만 PASS로 적혀 있고, 이 줄을 실행한 기록은 없습니다.
  - 패킷 56행에 따르면 `qa.mjs`도 `viewerHtml`을 참조합니다. 그런데 이 파일은 검토 자료에 없고, 실행하지도 않았습니다.
  - 뷰어 출력의 모양이 근본적으로 바뀌었습니다. 예전에는 JSON과 `<script>`를 넣었고(diff 94·96행), 지금은 완성된 정적 HTML을 넣습니다(diff 119행). 따라서 `qa.mjs`에 `<script>`, JSON 키, 원본 코드 글자를 찾는 기대가 있으면 실패합니다.
  - 이것은 "이미 통과한 시험의 반복"이 아닙니다. 시험의 입력(뷰어 함수)이 바뀌었기 때문입니다. preflight 필수 검증 1번도 이 시험들만 골라 실행하라고 했습니다.
- 영향:
  - 병합하면 곧바로 운영에 배포됩니다. 그 뒤 main의 `run-qa.mjs`가 실패할 수 있습니다.
  - 그러면 다음 작업에서 이미 있던 실패와 새 실패를 구분하기 어려워집니다. 12/21에 main QA가 2개 실패한 채 남아 있던 일과 같은 종류입니다.
  - 운영 화면 자체가 깨질 위험은 낮습니다.
- 최소 수정안: 아래 둘 중 하나를 하고 결과를 패킷에 적습니다.
  - `qa.mjs`와 `simple-qa.mjs`의 뷰어 관련 시험만 각 한 번 실행합니다. 실패하면 같은 날 main 사본에서도 돌려, 원래 있던 실패인지 이번 변경 때문인지 나눕니다.
  - 또는 `grep -n "viewerHtml" talkflow/qa.mjs`로 그 시험의 기대 문자열이 새 정적 출력에도 들어 있는지 보여 줍니다. 다만 `simple-qa.mjs:66`은 바뀐 줄이므로 최소 한 번은 실행합니다.

## P2

**1. 시험이 정책 위반 일부를 못 볼 수 있습니다**

- 근거:
  - `csp-browser-qa.mjs:134`: 콘솔 오류 중 `Content Security Policy|Refused to`가 들어간 글을 오류 목록에서 뺍니다.
  - 뷰어 묶음(`215-238`)은 Blob 새 창에서 `window.cspViolations`가 0건인지 확인하지 않습니다.
  - 첫 접속과 관리자 로그인(`137-148`)에서 생긴 위반 기록은 `164`의 다시 열기로 지워집니다. 그래서 확인되지 않습니다.
- 영향:
  - 지금은 화면 구조 일치, 가로 넘침 검사, 직접 본 화면으로 간접 확인한 상태입니다.
  - 나중에 뷰어 style이 막히거나 로그인 중 통신이 막혀도 시험이 통과할 수 있습니다.
- 최소 수정안:
  - 뷰어 새 창과 다시 열기 직전 화면에서 `cspViolations` 0건을 확인하는 줄을 넣습니다.
  - 이번 결과를 다시 돌릴 필요는 없습니다. 다음에 이 시험을 고칠 때 넣습니다.

**2. v4 뷰어 적용 범위가 좁습니다**

- 근거:
  - 시험 자료는 v4 template A뿐입니다(`flow-fixtures.json:20`). template B 분기(`app.js:1567`의 `randomQuestions`·`balanceGame`)는 실행된 적이 없습니다.
  - `Generation.VERSION`(`v2-fail-closed`, `generation-engine.js:4`)으로 만든 승인 토픽은 `legacyCards`로 갑니다. 그 토픽에는 `hook`이 없어서 안내 카드가 대신 나옵니다.
  - 그 안내 문구는 "형식이 완전하지 않아"입니다(`app.js:1572`). 지원하지 않는 형식인데 깨진 자료처럼 읽힙니다.
- 영향:
  - 예전에는 화면 전체가 비었습니다(창 안의 스크립트에서 예외가 남). 그러니 이번 변경은 개선이고, 회귀(전에 되던 것이 안 됨)는 아닙니다.
  - 다만 template B 토픽은 실제 공개 화면에서 처음 확인하게 됩니다.
- 최소 수정안:
  - 후속 작업에서 template B 합성 토픽 1건을 `viewer(mixed)` 확인에 넣습니다.
  - 지원하지 않는 엔진에는 "공개 뷰어에서 지원하지 않는 형식"이라는 문구를 따로 씁니다.

**3. 배포 후 점검이 배포된 커밋을 확인하지 않습니다**

- 근거:
  - `postdeploy-readonly.mjs:14`: `expectedSha`는 40자리 형식인지만 보고, 결과 파일에 적기만 합니다.
  - 파일 비교의 기준은 이 PC의 `HEAD`입니다(`:24`).
- 영향:
  - 패킷 8행의 "Git SHA 확인"을 이 스크립트가 대신해 주지 않습니다.
  - worktree의 HEAD가 병합 커밋과 다르면, 파일 내용이 같더라도 어느 배포를 점검했는지 증명이 약해집니다.
- 최소 수정안:
  - 배포 뒤 `vercel inspect` 또는 `gh api repos/<repo>/commits/main/status`로 고정 프로젝트(`prj_4ny5…`)의 운영 배포가 `expectedSha`인지 따로 확인합니다. 그 결과를 영수증에 적습니다.
  - 또는 스크립트 안에서 `git rev-parse HEAD`와 `expectedSha`가 같은지 확인합니다.

**4. fonts.gstatic.com 허용은 실제로 시험되지 않았습니다**

- 근거:
  - 두 시험 모두 Google Fonts의 CSS를 빈 내용으로 가짜 응답합니다(`csp-browser-qa.mjs:128`, `postdeploy-readonly.mjs:54`).
  - 그래서 폰트 파일 출처(`font-src https://fonts.gstatic.com`) 허용은 한 번도 실행되지 않았습니다.
- 영향: 위험은 낮습니다. 막히더라도 기본 글꼴로 바뀌는 정도의 화면 차이입니다.
- 최소 수정안: 배포 뒤 운영 화면을 열어 콘솔에 `font-src` 위반이 없는지 한 번 봅니다.

**5. 예전에 기록한 문제와 허용 범위(기록만)**

- `app.js:448`의 이스케이프되지 않은 style 속성은 preflight P2-5에서 이미 지적했습니다. 이번 범위 밖으로 기록된 상태 그대로입니다.
- `img-src https:`와 `style-src 'unsafe-inline'`을 유지하는 것은 패킷 54행에 이유와 함께 적혀 있습니다. 이를 보류로 받아들입니다.

## 필수 검증

1. P1-1: `simple-qa.mjs`를 한 번, `qa.mjs`의 뷰어 관련 시험을 한 번 실행하고 결과를 패킷에 적습니다. 실패하면 main 사본과 비교해 원인을 나눕니다.
2. 병합 직전에 다음을 확인합니다.
   - `gh pr view <번호> --json files,commits`에 `vercel.json`·`app.js`·`simple-qa.mjs`와 마지막 커밋이 들어 있는지
   - `app.js`의 sha256이 `accepted-summary.json:55`의 `65b16318…`과 같은지(뒤 부정 시험 결과를 다시 쓴 근거)
   - `.vercelignore`가 `talkflow/artifacts/**`, `talkflow/*-qa.mjs`, `tmp/**`를 실제로 빼는지(이번 검토에서 확인 못 함)
3. 배포 뒤 다음을 확인합니다.
   - 고정 프로젝트의 운영 배포 커밋이 병합 커밋인지(P2-3)
   - `postdeploy-readonly.mjs <sha>`가 PASS인지
   - `/talkflow/`와 `/talkflow/member/`에 CSP 헤더가 하나뿐이고 Report-Only 헤더가 없는지
   - 운영 화면 콘솔에 `font-src` 위반이 없는지(P2-4)
   - 운영 Vercel 상태의 description이 ready인지(배포 한도 거절 여부)
4. 문제가 보이면 패킷 55행 순서를 따릅니다. 먼저 `dpl_A4p2YxEYYWWZMcBw5mVysM1hTxA7`로 `vercel rollback`을 하고, 그다음 되돌리는 PR을 만듭니다.
