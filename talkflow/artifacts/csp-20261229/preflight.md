<!-- 자동 생성: scripts/claude-collaboration-review.ps1 / preflight / 20261230-120320 / opus -->
# Claude Code preflight 검토

## 결론

조건부 진행 가능합니다. 다만 P1 2건을 구현과 검증 계획에 반영해야 합니다.

- 검토 대상 diff(`tmp/review-evidence/20261230-120320-preflight.diff`)는 비어 있습니다. 그래서 이번 검토는 작업 패킷의 설계와 지금 코드(`vercel.json`, `talkflow/app.js`, `index.html`, `member.html`, `member.js`, `talkflow-ai-client.js`)만 보고 판단했습니다.
- SQL·DB 함수·권한·동시성 변경은 없습니다. `MIGRATION-LEDGER.md:1`에도 "SQL 변경·실행 없음"이라고 적혀 있습니다. 따라서 이미 적용된 마이그레이션을 고쳤는지, `tests/sql/` 시나리오가 필요한지는 해당 없음입니다.
- 설계 방향은 맞습니다.
  - 브라우저 요청(connect-src, 브라우저가 접속할 수 있는 주소 목록)은 같은 사이트와 `api.github.com`뿐입니다(`talkflow-ai-client.js:10,25-31`, `member.js:10-31`, `app.js:1568`).
  - 화면에 인라인 이벤트 속성(`onclick="..."` 같은 HTML 속성)은 없습니다. 모두 JS에서 `.onclick=`으로 연결합니다(`app.js:994-1033`, `1668-1729`).
  - 인라인 style 속성(`app.js:448,671,676,679`, `member.js:14-22`)과 `<style>` 태그(`index.html:7`, `member.html:7`)는 `style-src 'unsafe-inline'`을 유지하므로 그대로 동작합니다.
  - 새 창(Blob 주소)으로 연 뷰어는 연 화면의 보안 정책(CSP, 브라우저가 허용하는 자원 출처 규칙)을 그대로 물려받습니다. 그래서 지금의 인라인 script를 없애야 한다는 판단(패킷 19행)이 맞습니다.
- 확인 못 함: `index.html:136-144`, `member.html:46`이 불러오는 스크립트 8개(`sample-topics.js`, `anthropic-models.js`, `session-workflow.js`, `conversation-fixtures.js`, `generation-engine.js`, `simple-generation.js`, `topic-v4-generation.js`, `legacy-repair-prompt.js`)가 검토 자료에 없습니다. 이 파일들에 eval, 외부 요청, 인라인 실행이 있는지는 보지 못했습니다.

## P0

없음

## P1

**1. 화면에서 뷰어 HTML을 만들 때 오류가 나면 Gist 백업 저장 전체가 실패합니다**

- 근거:
  - `app.js:1566`이 `files` 객체 안에서 `viewerHtml(approvedMonth())`를 `try` 블록 밖에서 부릅니다. `try`는 1567행부터 시작합니다. `app.js:1549` `openViewer`에도 `try`가 없습니다.
  - 지금 뷰어는 토픽을 JSON으로 넣기만 합니다. 내용을 그리는 일은 뷰어 창 안에서 하므로(`app.js:1554` 끝의 `innerHTML=`) 모양이 안 맞는 토픽이 있어도 관리자 화면에서는 오류가 나지 않습니다.
  - 그런데 뷰어가 그리는 형식은 `v3-simple`과 예전 형식(`t.hook.en`, `t.smallTalk`, `t.finalRound.questionEn` 등) 두 가지뿐입니다(`app.js:1554`).
  - 승인 토픽은 `TopicV4`·`Generation`·`conversationFlow` 엔진으로도 만들어질 수 있습니다(`app.js:298-309`, `528-533`). 이런 토픽이 예전 형식 분기로 들어가면 `undefined.en`에서 TypeError가 납니다.
  - 그리는 시점을 생성 시점(관리자 화면)으로 옮기면 이 오류가 관리자 화면에서 터집니다. 그러면 처리되지 않은 오류가 되어 월 토픽 JSON 백업까지 Gist에 저장되지 않고, 알림도 뜨지 않습니다.
- 영향: 운영 데이터 백업 경로가 회귀합니다(데이터 무결성, 실패 복구). 지금 운영 토픽 대부분이 v4라면 매번 생길 수 있습니다.
- 최소 수정안:
  - 토픽 하나씩 `try/catch`로 그립니다. 실패한 토픽은 건너뛰거나 짧은 안내 카드로 대신하고, `viewerHtml`은 절대 예외를 던지지 않게 합니다.
  - `gistPush`는 `files` 만들기를 `try` 안으로 옮겨 실패하면 알림을 띄웁니다.
  - 새 회귀 시험에 다음 두 경우를 넣습니다.
    - 승인된 v4 합성 토픽이 섞인 달: JSON 백업 파일과 뷰어 파일이 모두 만들어지는지
    - 필드가 빠진 토픽: 다른 토픽은 그대로 그려지는지
  - 예전 뷰어가 v4 토픽에서 빈 화면이었다면 그 사실(지금도 있던 문제)도 기준 fixture에 적어 둡니다.

**2. 정책을 강제로 바꾸기 전에 "차단될 것이 없다"는 근거가 부족합니다**

- 근거:
  - 지금 report-only 헤더(`vercel.json:26`)에는 `report-uri`·`report-to`가 없습니다. 그래서 운영에서 정책 위반 기록이 한 번도 모이지 않았습니다. "report-only로 시험 운영했다"는 근거가 없는 셈입니다.
  - 그 헤더는 `connect-src https: wss:`와 `script-src https:`를 넓게 허용하고 있었습니다. 이런 허용이 실제로 필요했는지 확인되지 않았습니다.
  - 위 "확인 못 함"의 스크립트 8개(기사·RSS, 생성 엔진, 견본 자료)가 외부 주소에 요청하거나 `new Function`, 문자열 `setTimeout`을 쓰면 운영에서 바로 막힙니다.
  - 회원 화면(`member.html`)도 같은 헤더(`/talkflow/(.*)`)를 받습니다. 막히면 회원 약 200명 전원에게 영향이 갑니다.
- 영향: 운영 배포 직후 관리자 생성이나 회원 열람이 조용히 실패할 수 있습니다. 화면은 뜨지만 기능이 안 되는 형태로 나타납니다.
- 최소 수정안:
  - 구현 단계에서 운영에 올라가는 `talkflow/*.js` 전체를 정적으로 훑는 목록을 만들고 결과를 패킷에 적습니다. 찾을 것: `fetch(`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon`, `import(`, `new Function`, `eval(`, 문자열 `setTimeout`·`setInterval`, `javascript:`, `on*=` 속성, 외부 `<script>`·`<iframe>`·`<img>` 주소.
  - `csp-browser-qa.mjs`는 실제 `index.html`과 `member.html`을 스크립트 전체와 함께 불러옵니다. 그리고 `securitypolicyviolation` 이벤트(정책 위반 신호) 수집기를 붙인 상태로 아래 흐름을 각각 끝까지 돌리고, 위반 0건을 확인합니다.
    - 관리자: 로그인, 토픽 생성(합성 API), 기사 미리보기, 직접 수정, 승인, 인쇄, 뷰어, Gist 저장·불러오기
    - 회원: 로그인, 토픽 열람, 진도 저장

## P2

**1. 뷰어 비교는 글자 그대로가 아니라 화면 구조로 해야 합니다**

- 근거:
  - 관리자 화면의 `esc`는 `'`를 `&#39;`로 바꿉니다(`app.js:15`). 지금 뷰어의 `esc`는 `'`를 바꾸지 않습니다(`app.js:1554`).
  - 지금 뷰어는 `innerHTML`로 넣은 뒤 브라우저가 다시 정리한 결과를 보여 줍니다.
- 영향: 결과 문자열을 그대로 비교하면 실제로는 같은데 다르다는 판정이 나오거나, 비교 방법을 억지로 맞추게 됩니다.
- 최소 수정안: 기준 fixture와 새 결과를 모두 브라우저에서 해석한 `main.innerHTML`(또는 화면 구조와 글자)로 비교합니다. 날짜 칸이 이스케이프 없이 들어가는 부분(`'<p class="eyebrow">'+t.date`)은 날짜 형식 검사(`app.js:1552`)로 막혀 있으니 그 검사를 그대로 둡니다. 토픽 순서도 `Object.values(normalized)` 순서와 같게 유지합니다.

**2. 정책을 강제한 뒤 운영 위반을 알 방법이 없습니다**

- 근거: 새 정책에도 보고 주소가 없습니다(패킷 15행).
- 영향: 배포 뒤 운영에서만 생기는 차단을 사용자 신고 전까지 모릅니다.
- 최소 수정안: 이번 범위에서는 보고 주소를 넣지 않는 것이 맞습니다(TalkFlow 함수가 이미 12개 한도). 대신 이유와 후속 조건을 패킷에 적습니다. 나중에 넣는다면 새 함수를 만들지 말고 기존 함수와 `vercel.json` rewrite로 연결합니다.

**3. 되돌리기 절차가 정해져 있지 않습니다**

- 근거: 패킷 31-32행에 alias·promote 금지만 있고, 문제가 생겼을 때의 절차가 없습니다. 병합이 곧 운영 배포이고, Vercel 하루 배포 한도에 걸린 전례도 있습니다.
- 최소 수정안: "위반이 확인되면 직전 운영 배포로 `vercel rollback`(고정 프로젝트 확인 뒤)을 먼저 하고, 되돌리는 PR은 그다음"이라는 순서를 패킷에 적습니다. 배포 전에 그날 계정 전체 배포 수도 확인합니다.

**4. CSP 헤더 두 개를 하나로 합쳐야 합니다**

- 근거: `vercel.json:25-26`.
- 영향: 강제 헤더 두 개를 남겨도 동작은 같습니다(두 정책의 교집합이 적용됨). 하지만 나중에 고칠 때 헷갈립니다.
- 최소 수정안: `object-src`·`base-uri`·`frame-ancestors`를 새 정책 한 줄에 합치고 Report-Only 헤더는 지웁니다. 시험에서는 CSP 헤더가 하나뿐인지와 지시어가 모두 들어 있는지를 확인합니다.

**5. 기존 문제(이번 범위 밖, 기록만)**

- 근거: `app.js:448`의 `style="background:${posterTopicColor(topic)}"`가 이스케이프되지 않습니다.
- 영향: style 속성 주입 여지가 있습니다. 이번 CSP 변경과는 관계없습니다.
- 최소 수정안: 후속 작업으로 기록만 합니다.

## 필수 검증

1. 기존 QA 중 바뀌는 파일을 읽는 시험을 찾습니다. `grep -rn "Content-Security-Policy\|Report-Only\|viewerHtml\|<script>const topics" talkflow/*qa*.mjs`로 찾은 시험만 실행하고 결과를 패킷에 적습니다.
   - 코드가 바뀌었으므로 최종 커밋에서 `node talkflow/run-qa.mjs`를 한 번 돌리는 것은 "성공 검사 반복"이 아닙니다.
   - 결과는 같은 날 main 사본의 결과와 나란히 비교해, 원래 있던 실패와 이번 변경 때문에 생긴 실패를 구분합니다.
2. P1-2의 정적 목록 결과 0건과, 두 페이지 전체 흐름에서 `securitypolicyviolation` 0건을 확인합니다. 함께 확인할 것:
   - 다른 출처 스크립트, 인라인 스크립트, eval, 외부 fetch가 막히는지 단언합니다.
   - 시험 중 Google Fonts·Gist 요청은 route mock(가짜 응답)으로만 처리되고, 운영·AI·DB 요청은 0건이었다는 기록을 남깁니다.
3. 뷰어 확인:
   - 기존 v2·v3-simple 기준 fixture와 화면 구조가 같은지
   - 결과 HTML에 `<script`와 `on*=` 속성이 0개인지
   - 합성 악성 문자열(`<img src=x onerror=…>`, `</script>`)이 글자로 그대로 남는지
   - v4나 필드가 빠진 토픽이 섞여도 `gistPush`의 JSON 파일과 뷰어 파일이 모두 만들어지는지(P1-1)
   - Blob 새 창이 새 정책 아래에서 정상 표시되는지
4. v4 인쇄가 새 정책 아래에서 A4 두 쪽 PDF(`page.pdf()`)로 나오고, 동적 `@page` style(`app.js:481`)이 적용되는지 확인합니다.
5. 배포 뒤 확인:
   - 고정 프로젝트와 Git SHA
   - 운영 주소 `/talkflow/`와 `/talkflow/member/` 응답에 CSP 헤더가 하나뿐이고 지시어가 모두 있는지, Report-Only 헤더가 없는지
   - 운영의 실제 정적 파일을 합성 API와 묶어 열었을 때 콘솔과 `securitypolicyviolation`이 0건인지
   - 문제가 있으면 바로 `vercel rollback`
