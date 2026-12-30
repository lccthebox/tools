# TalkFlow 자원 CSP 강제 적용

## 승인·소유·위치

- 사용자 이번 요청: 남은 CSP 강화, 키·운영 데이터 제외한 이번 코드/합성 시험의 Claude 검토 승인, 공개 뷰어·인쇄 유지, 문제없으면 PR 일반병합/운영 배포. 성공 검사 반복 금지. 알림·폴더 정리 제외.
- 구현 Codex, 독립 읽기 전용 검토 Claude Code(공식 collaboration 스크립트 사용).
- 저장소 lccthebox/tools, branch `codex/talkflow-csp-enforcement-20261229`, 등록 worktree `C:/Users/thebox/Documents/thebox-admin/tmp/talkflow-csp-enforcement-20261229`.
- 기준 origin/main `0de15e14493a1a26ec17eb3c91b00d721adf4ac7` (#92). 다른 개발 채팅에 파일/배포 소유 조율 요청, 현재 알려진 교집합 없음. thebox-admin 제품·SQL·공용 브라우저 포트/잠금은 소유하지 않는다.
- 예상 변경: vercel.json의 TalkFlow HTML 자원 정책, app.js viewerHtml의 인라인 실행 제거, 신규 csp-browser-qa.mjs와 합성 fixture/검토/증거. API·로그인·세션·초안·저장·SQL은 변경하지 않는다.

## 목표와 설계

기존 강제 object/base/frame 보호를 유지하면서 report-only 자원 정책을 최소 허용 출처의 강제 정책으로 전환한다.

제안: default-src self; script-src self(unsafe-inline/eval/전체https 제거); script-src-attr none; connect-src self+https://api.github.com; style-src self+unsafe-inline+https://fonts.googleapis.com; font-src self+https://fonts.gstatic.com+data; img-src self+https+data+blob; frame-src none; media-src self+blob; worker-src none(현재 사용0); form-action self; object-src none; base-uri self; frame-ancestors none.

- 외부 스크립트·인라인 실행과 임의 fetch를 막되 same-origin API, Gist 브라우저 요청, Google Fonts는 유지한다. 서버 Anthropic/DB 주소는 브라우저 connect-src 허용 대상이 아니다.
- 기사·QR 등 이미지에 쓰일 수 있는 HTTPS 이미지는 이번에 유지한다. 이미지 출처의 추가 한정은 실제 계약 확인 후 별도 후속이며 script/connect 강화의 이유 없는 면제가 아니다.
- 기존 뷰어는 승인 토픽을 JSON으로 담은 인라인 script가 화면을 채운다. 동일한 escaping/구조/문구/CSS로 main 내용을 생성 시점에 HTML로 넣어 script 없이 Blob 새 창/다운로드에서 표시한다. 데이터 저장/승인 여부/공유 URL은 바꾸지 않는다.
- style unsafe-inline은 기존 HTML·동적 인쇄 style과 출력 서식 유지를 위해 이번에 유지한다. 이를 strict script 정책 완료와 혼동하지 않으며 향후 style 강화를 한다면 별도 호환 변경으로 다룬다.
- 기존 report-only 헤더는 새 강제 정책으로 대체한다. API 헤더는 그대로다. 프로젝트·도메인·환경변수·키·유료 설정은 변경하지 않는다.

## 새 검증 계획

1. 변경 전의 기존 viewerHtml만 안전한 합성 입력으로 호출해 두 형식(v2/v3-simple)의 본문 구조를 기준 fixture로 보존한다. 기존 QA suite를 실행하는 작업이 아니다.
2. 새 CSP 회귀는 임의 포트의 로컬 HTTP 서버에서 vercel.json의 실제 정책을 내려준다. 별도 임시 브라우저 context와 합성 API만 사용한다. 운영/Gist/AI/DB 연결은 0, 외부 font/Gist는 route mock만 허용한다.
3. 신규 정책 단언: self 스크립트/이벤트 연결·same-origin API·허용 Gist/폰트 정상, 임의 외부 스크립트/인라인/eval/외부 fetch 차단, 보안 헤더 유지.
4. 공개 Blob·다운로드 HTML의 본문이 기준 fixture와 같고 script/이벤트 속성이 없으며 합성 악성 문자열이 텍스트로 남는지 확인한다.
5. 현재 v4 합성 토픽의 기존 인쇄 경로가 CSP 아래에서 두 A4 페이지/PDF와 내용·스타일을 유지하는지 확인한다. 기존 인쇄 suite를 재실행하지 않고 새 정책과 결합된 경우만 확인한다.
6. 독립 preflight→최소 구현/새 회귀→postflight. P0/P1 해소 후 한 번 push·PR. 기존 성공 그룹은 입력/범위가 같은 원문만 재사용한다. 전체 run-qa/SQL/실제 생성/고객자료 시험은 반복하지 않는다.
7. main 일반병합은 Git 운영 자동배포와 같으며 이번 사용자 승인에 따른다. 배포 전 tools 다른 담당과 최종 조율. 고정 production 프로젝트 thebox-talkflow(`prj_4ny5VhlbGHih68ErkycPyAAjziI8`), 팀 `team_M86Rz5cpbQgSRdVL2Mljs3GP`. 수동 중복 배포/alias/promote/새 프로젝트 없음.
8. 배포 후 고정 프로젝트·Git SHA·운영 별칭·강제 헤더·공개 진입 확인. 실제 로그인·토픽/회원 쓰기·공개 게시·Gist/AI 쓰기는 하지 않는다. 필요 화면은 실제 배포의 정적 자산을 읽어 격리 합성 API와 결합해 확인한다.

## 검토 자료 격리

공식 `scripts/claude-collaboration-review.ps1`을 바이트 변경 없이 별도 로컬 review carrier로 복사해 실행한다. 이 carrier에는 이번 승인 코드·합성 fixture·작업 패킷·검토 규칙 사본만 넣는다. .env/.vercel/키·운영 DB/고객/예약/결제 자료·다른 작업 인계서는 넣지 않는다. 원본 전체 저장소에 대한 검토 권한을 이번 자료 범위로 확대하지 않는다. carrier는 제품 구현 위치가 아니라 검토 전달용 artifact이며 실제 수정은 위 등록 worktree에서만 한다. 검토 원문은 손대지 않고 배포 제외 artifacts에 보존한다.

## 상태

작업명 날짜는 이전 설계20261229에서 이어받았고 실제 구현·검토 실행일은2026-12-30이다. 최종 시각은 영수증의 UTC 시간을 따른다.

## 사전 검토 반영

- `artifacts/csp-20261229/preflight.md`는 Opus 원문이며 변경하지 않았다.
- P1 뷰어 오류가 Gist JSON 백업까지 중단시키는 위험: 기존 v2/simple 본문을 같은 escaping으로 정적 렌더링한다. 현재 v4 형식은 정적 카드로 표시하며, 불완전/미지원 토픽 한 건은 안전한 안내 카드로 격리한다. Gist 파일 생성도 기존 try 안으로 옮겨 알림 경계를 유지한다. 과거 inline renderer는 v4와 손상 자료에서 오류가 날 수 있었고, 이를 관리자 실행으로 옮겨 전파시키지 않는다.
- P1 전체 클라이언트 의존성: `artifacts/csp-20261229/client-inventory.json`의11개 js 전부 정적 확인. 동적 실행/eval/문자열 타이머·동적 script/iframe·HTML 인라인 이벤트 속성0. 나머지8개 초기 스크립트도 사후 검토 carrier에 포함한다. source/Gist 링크·schema/example URL을 실제 fetch로 잘못 분류하지 않는다.
- 새 회귀는 실제 index/member HTML과 전체 초기 스크립트·실제 강제 헤더를 함께 사용한다. 로그인/실제 생성 함수와 합성 API·직접 수정·승인·Gist 송수신·회원 로그인/열람/진도·Blob/다운로드·v4 인쇄를 확인한다. 운영/AI/DB/Gist 외부 쓰기0.
- v2/simple 비교는 기준 fixture와 실제 DOM의 정규화된 main 구조를 비교한다. 날짜 정규식과 입력 순서를 유지한다. 새 fixture는 모두 합성이다.
- 새 정책은 기존 강제 지시어와 합쳐 헤더 하나로 전달한다. report-only 제거 단언 포함. 첫 로컬 헤더 제거의 CRLF 처리 실패 및 시험 설정 실패 로그는 tmp에 보존하며 운영에 반영하지 않았다.

## 보류 P2·검증 범위

- 보고 수집 endpoint는 추가하지 않는다. 알림/감시 구현은 사용자 보류이고 새 함수·원문 전송·비용은 이번 범위가 아니다. 실제 위반 제보 또는 향후 개인정보 없는 수집 설계 승인 때만 다룬다.
- inline style/HTTPS 이미지 허용은 기존 인쇄·카테고리·QR/출처 이미지 서식 호환을 위한 명시 범위다. 엄격한 script/connect 정책과 구분한다. source의 기존 poster 색상 검증 관련 지적은 별도 후속으로 기록하고 이번에 무관한 스타일 저장 로직을 바꾸지 않는다.
- 롤백: 새 정책 문제를 관측하면 고정 프로젝트/현재 배포를 확인하고 직전 READY `dpl_A4p2YxEYYWWZMcBw5mVysM1hTxA7`/0de15e14로 공식 `vercel rollback`을 먼저 수행한 뒤 되돌림 PR을 조율한다. alias/promote로 우회하지 않는다. 배포 전 현재 기준과 계정 배포 상태를 읽기 전용으로 확인한다.
- 기존 viewer 참조는 qa.mjs/simple-qa.mjs 두 legacy suite에 있다. simple의 inline JS 소스 문자열 기대만 실제 출력 EASY TALK로 정정한다. 전체 legacy/프록시/SQL/초안 suite를 반복해도 새 HTTP CSP를 적용하지 않는 기존 하네스라 이번 정책 차단 근거가 되지 않는다. 사용자의 성공 검사 반복 금지에 따라 실제 정책을 내려주는 새 CSP 통합 회귀와 필요한 정적 검사만 수행한다. 기존 성공·legacy 분류 원문은 보존하고 새 전체 통과로 소급하지 않는다.

최종 결과와 사후 검토·배포 영수증은 완료 시 추가한다. 현재 SQL/운영 쓰기0.

## 사후 검토 전달 시점 결과

- 새 정책 red: 변경 전 enforced script-src 부재를 신규 회귀로 재현. 헤더 CRLF 제거/로컬 시험 경로 설정 실패는 원문 로그로 보존했다.
- 합성 관리자 로그인/실제 생성 함수는 새 정책 아래에서 실행됐으며 `tmp/csp-new-policy-run-5.log`와 generated-synthetic-topic.json을 재사용했다. 실제 AI 호출은0이다.
- `result-ui.json`: 직접 수정·승인·Gist JSON/정적 뷰어 송수신, 합성 외부 폰트/통신, 예상 밖 요청·화면 오류0. 모델 생성은 위 성공 결과 재사용.
- `negative-accepted-from-first-run.json`: inline script/이벤트 속성/eval/임의 외부script/fetch 차단5단언이 뷰어 긴 문자열 폭 실패 전 완료됐다. 이후 변경은 viewerHtml 내부의 줄바꿈 CSS와 시험 설정뿐이며 CSP와 viewerHtml 밖 app 본문의 지문이 같음을 확인해 이 성공 그룹은 재실행하지 않았다.
- `result-viewer-member-print.json`: 기존v2/simple DOM 동일, script/인라인 핸들러 없는 Blob·다운로드 HTML, 375px/1280px 출력, 회원 로그인/열람/진도 합성 저장, v4 A4 PDF2쪽, 동적 게시판 @page PDF 규격 유지. 오류·예상 밖 통신0.
- 집계 `accepted-summary.json`: 위 증거를 합친 고유 단언34개. 전체 QA를 한 번에 재실행한 결과로 표현하지 않는다. 원래 suite 재실행0, 운영 연결/쓰기/Gist 외부쓰기0. fixture baseline/flow는 기존의 가상 자료와 새 합성 문자열만 사용했다.
- 모바일 공개 뷰어와 2쪽 인쇄 화면을 직접 시각 확인했다. inline script처럼 보이는 합성 문자열은 실행되지 않고 글자로만 보인다. 공용 앱 파일을 개행 변환해 대량 diff를 만들지 않았으며 실질 제품 변경은 제한된 viewerHtml/Gist 오류 경계와 단일 CSP 헤더다.
- 배포 후 재검사는 artifacts/csp-20261229/postdeploy-readonly.mjs의 명시 실행만 한다. 운영 정적 파일/헤더를 읽고, API는 브라우저에서 합성 GET 응답으로 차단 대체한다. 실제 로그인·생성·멤버/토픽 쓰기0이며 바뀐 모바일 뷰어·2쪽 인쇄·회원 진입만 확인한다. 부정 차단/생성/진도/초안 시험은 반복하지 않는다.

모든 검토·자료·QA artifacts는 기존 .vercelignore의 talkflow/*.md, talkflow/*-qa.mjs, talkflow/artifacts/**, tmp/**에 따라 웹 배포에서 제외된다.

## 사후 P1 및 delta 검토 요청

- Opus postflight 원문 `artifacts/csp-20261229/postflight.md`의 유일 P1은 기존 viewer 참조 시험과 바뀐 simple 기대값의 실행 근거였다. 이를 위해 `legacy-viewer-assertions.mjs`가 실제 simple-qa의 변경된 callback과 qa.mjs의 기존 뷰어 DOM/8토픽·유해 markup·폭 단언 블록을 추출해 그대로 실행했다. 전체 legacy 생성/공통 suite는 실행하지 않았다.
- 신규/표적7개 PASS, 증거 `legacy-viewer-targeted-result.json`와 logs/csp-legacy-viewer-targeted-final.log. 최초 기본 브라우저 경로가 없어 실행 전 실패한 로그도 tmp에 보존하고 기존 설치 Chrome을 지정해 완료했다. 새 브라우저 설치 없음.
- P2 template B 합성 토픽과 미지원 Generation 엔진 문구/입력 보존 단언을 위 표적 실행에 함께 넣었다. 지원되는 v2/simple DOM 계약은 기존 단언으로 그대로 확인했다.
- P2 배포 SHA: postdeploy 스크립트는 이제 별도 CLI GET으로 생성한 tmp/csp-production-verified.json의 고정 project/team/READY/production/alias/expected SHA까지 확인해야 실행된다. 소스 비교 HEAD와 배포 merge SHA는 따로 기록한다.
- P2 폰트: 배포 후에는 폰트 CSS/woff를 빈 mock으로 바꾸지 않고 Google Fonts/gstatic 공개 GET만 허용해 실제 font-src 위반0을 확인한다. TalkFlow API는 여전히 합성 GET 응답으로 대체하므로 운영 API/로그인/쓰기0이다.
- P2 기존 회귀의 초기 로그인·뷰어 위반 수집 시점 문제는 기록을 수용한다. 이번에는 기존 성공 그룹을 재실행하거나 통과로 소급하지 않고, 배포 후 명시 smoke의 모든 새 페이지에서 초기 로드부터 CSP/콘솔 오류를 수집해 보완한다. 이후 QA를 변경할 때 해당 그룹별 위반0 단언을 추가한다.
- style/HTTPS 이미지 허용·보고 endpoint 생략·poster 색상 검증 후속은 앞서 정한 범위/재개 조건을 유지한다. 이번 delta는 이 허용을 넓히지 않는다.

이번 검토는 위 P1 증거와 작은 fallback 문구/배포 후 검증 보완 차이만 읽는다. 이전에 해결된 P1·전체 클라이언트 소스·통과한 흐름을 다시 검토/실행할 필요가 없다. 이전 raw 검토는 보존한다. 새 postdeploy 명시 smoke는 배포 뒤 한 번만 수행할 예정이며 아직 실행했다고 표시하지 않는다.

## 최종 검토·P2 처리

- Opus 최종 `postflight-delta.md`: P0/P1 없음, 병합 차단 사항 없음. 원문을 그대로 보존한다.
- UI/뷰어·회원·인쇄34단언의 실행 당시 app 해시와 최종 catch 문구 보완 뒤 해시를 accepted-summary에 둘 다 기록한다. 전자는65b16318…이고 최종은60410e1c…이다. negative5그룹은 전체 app 해시가 아니라 변경 없는 정책/viewerHtml 밖 해시로 재사용했다. 정상 렌더링은 바뀌지 않았고 catch 문구·B형·기존뷰어 단언은 별도7 PASS다. 요약을 새 코드에서34개 전부 재실행한 것으로 해석하지 않는다.
- 표적 legacy 입력은 원래 생성8건 대신 같은 형식의 짧은 합성8건이다. 현재375px 긴 문자열 별도검사가 보완한다. 다음 표적 실행기 수정 때 원래 sample-topics 자료를 쓰며 이번 성공을 반복하지 않는다.
- 배포 메타 생성은 수동 작성이 아니라 인증된 Vercel CLI GET과 inspect만 사용한다. 순서: `vercel inspect thebox-talkflow.vercel.app --scope team_M86Rz5cpbQgSRdVL2Mljs3GP --json`으로 현재 별칭의 id 확인 → 그 id의 `/v13/deployments/<id>` GET → 고정 project/team/production/READY/meta.githubCommitSha 검증 → id/sha/projectId/ownerId/target/state와 UTC recordedAt을 tmp/csp-production-verified.json에 정규화한다. aliases는 API alias 배열을 신뢰하지 않고 방금 inspect로 확인한 hostname만 기록하며 aliasesSource/resolvedAliasId/recordedAt도 함께 보존한다.
- main 병합 뒤 origin/main을 읽어 own worktree만 해당 병합 커밋의 detached 검증 상태로 전환한다. 원래 작업 브랜치 ref·다른 worktree·미커밋은 보존한다. 이 상태에서 git show HEAD가 expected deployment SHA와 같음을 확인하고 postdeploy-readonly.mjs <mergeSHA>를 한 번 실행한다. 실제 배포는 이미 Git 자동으로 이루어지며 이 전환은 수동 재배포가 아니다.
- 메타 파일/alias 단언 실패는 정책 결함이 아니다. inspect로 먼저 원인을 확인하며 이를 이유로 정상 배포를 rollback하지 않는다. gstatic 요청이 없다는 단언만 실패하고 CSP 위반이 없으면 캐시/글자 범위 등 계측 조건을 기록하고 그 하나만으로 rollback하지 않는다. 실제 강제 헤더 불일치·CSP로 인한 화면/기능 결함일 때만 기존 롤백 절차를 쓴다.
- 직전 운영0de15e14/dpl_A4p2YxEYYWWZMcBw5mVysM1hTxA7와 고정 프로젝트/팀을 읽기 전용으로 재확인했다. 최근24h 조회27건/다음 페이지없음이며 요금/한도 보장은 아니고 설정 변경0이다.

배포 완료 영수증은 별도 로컬 파일에 남기고, 이를 기록하기 위한 두 번째 push/CI는 만들지 않는다.

최종 Git blob 확인에서 app.js의 한 줄 CRLF가 일반 Git 텍스트 저장 시 LF로 바뀌는 것을 확인했다. 검토 당시60410e1c…를 별도로 남기고 실행 토큰 변경 없이 그 한 CR만 정규화했다. 최종 Git/source 지문은8266dfbd…이다. UI/뷰어 묶음 당시65b16318…·검토 당시60410e1c…·최종8266dfbd…를 구분하며 기능 검사를 다시 돌린 것으로 쓰지 않는다. raw Opus 검토/원문 증거는 artifacts 전용 .gitattributes(-text, cr-at-eol)로 바이트 보존하고 일반 소스의 검사를 완화하지 않는다.
