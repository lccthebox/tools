# Talk Flow Security

## Trust boundary

브라우저는 Talk Flow UI와 same-origin API만 신뢰합니다. Anthropic key는 Vercel server environment에만 존재하며 `/api/talkflow/models`와 `/messages`가 고정 upstream URL을 호출합니다. CORS는 인증 수단으로 사용하지 않습니다.

## Authentication

- 관리자 비밀번호는 `scrypt$N$r$p$salt$digest` 형식의 hash로 저장합니다.
- session은 `TALKFLOW_SESSION_SECRET` HMAC으로 서명되고 8시간 뒤 만료됩니다.
- cookie는 `__Host-talkflow_session`, HttpOnly, Secure, SameSite=Strict, Path=/입니다.
- POST는 same-origin host와 `x-talkflow-request: app`을 모두 확인합니다.
- 비밀번호 원문은 DOM에 로그인 중에만 존재하고 localStorage/sessionStorage/URL에 저장하지 않습니다.

## Request limits

- login: IP당 15분 5회
- proxy: IP당 1분 30회
- message body: 120 KB 이하
- model: `claude-sonnet-4-6` only
- max tokens: 1–6000
- generation tools: `submit_simple_topic_plan`, `submit_simple_content` only
- connection probe와 고정 prefix의 이전 Talk Flow repair 요청 외 임의 prompt는 거부

관리자 로그인과 messages는 `server/talkflow/shared-rate-limit.js`가 공용 DB의 `reserve_talkflow_sensitive_rate_limit` RPC로 횟수를 예약합니다. 여러 서버 인스턴스가 같은 환경·scope·주소의 제한을 공유합니다. login은 900초5회, messages는60초30회이며 models·회원·Gist의 별도 기존 정책은 이 공유 제한과 구분합니다.

- 키는 버전·환경·scope·정규화 주소를 구분한 비식별 값입니다. 원주소·비밀번호·세션·API key·본문을 제한 표나 이 문서에 기록하지 않습니다. production/preview/development는 분리합니다.
- 저장소는 private schema/RLS 및 직접 권한 회수로 보호하고 RPC 실행은 service_role 전용입니다. 브라우저가 이 RPC를 직접 호출하지 않습니다.
- 응답 본문 확인까지 최대2초, 자동 재시도0입니다. 설정·RPC 응답·제한 확인에 실패하면 `rate_limit_unavailable`/503으로 막습니다. 실패했다는 이유로 더 허용하거나 세션을 로그아웃시키지 않습니다.
- 인메모리 캐시는 DB가 이미 거절한 결과만 최대1024키로 짧게 기억합니다. 로컬 카운터가 새 허용량을 주는 구조가 아닙니다.
- IPv6는 현재 주소 단위 정책입니다. /64 집계와 DB 잠금 대기 상한은 공용망 영향·기존 계약을 고려해 rate-v2 또는 실제 경합/지연 관측 시 다룬다는 기존 수용 조건을 유지합니다. 이번 문서 정리는 정책을 변경하지 않습니다.

SQL은2026-12-16 사용자가 적용했고 당시 권한·본문·원장 확인 및 tools PR82 운영 반영이 완료됐습니다. 공식 SQL·최종 시험·독립 검토·적용 증거는 [thebox-admin 기록](https://github.com/lccthebox/thebox-admin/blob/main/docs/quality/TALKFLOW-SHARED-LIMITER-RECORD-20261229.md)에서 관리합니다. 생성 적용파일은 과거 적용 기록이며 다시 실행하라는 안내가 아닙니다. 이 문서는2026-12-29 기존 기록·현재 소스 계약을 대조한 것이며 운영을 새로 조회한 결과가 아닙니다.

## Browser resource policy

`vercel.json`은 TalkFlow 문서에 하나의 강제 CSP를 적용합니다. 스크립트는 same-origin만 허용하고 inline script·이벤트 속성·eval·임의 외부 스크립트를 막습니다. 브라우저 통신은 same-origin API와 기존 Gist 연결용 `https://api.github.com`으로 한정합니다. object/frame/worker는 차단하고 base/form은 same-origin으로 제한합니다.

인쇄·기존 화면 서식에 필요한 inline style, Google Fonts의 CSS/폰트 출처, HTTPS/data/blob 이미지와 same-origin/blob media는 명시적으로 유지합니다. 이는 inline script 실행 허용이 아닙니다. 공개 뷰어는 실행 코드 없이 escaped 정적 HTML을 만들며, 한 토픽의 형식 오류가 다른 토픽이나 Gist JSON 백업을 중단시키지 않도록 격리합니다. 기존 v2/simple 출력 구조와 Blob·다운로드·v4 인쇄는 합성 입력으로 확인합니다.

정책 수집 endpoint나 새 외부 전송처는 추가하지 않습니다. 초기 광범위 report-only 정책은 제거합니다. 이번 강화의 검토·새 시험·배포 근거는 [CSP 작업 기록](TALKFLOW-CSP-20261229.md)을 따르며, 정책을 바꾸었다는 이유로 이미 통과한 SQL·세션·초안 시험을 반복하지 않습니다.

## Key rotation

1. Anthropic에서 새 key 생성
2. Vercel `ANTHROPIC_API_KEY` 교체
3. Preview 재배포 후 Models/Messages 200 확인
4. 이전 key 폐기
5. client direct request와 저장소 secret scan 재실행

관리자 비밀번호 변경은 새 hash로 `TALKFLOW_ADMIN_PASSWORD_HASH`를 교체하고 `TALKFLOW_SESSION_SECRET`도 함께 회전해 기존 session을 모두 무효화합니다.

## Incident response

의심스러운 사용이나 유출 가능성이 있으면 Anthropic key를 즉시 폐기하고 Vercel deployment 접근을 제한합니다. 다음으로 session secret과 관리자 password hash를 회전하고, Vercel function logs에는 status, error type, request id만 남았는지 확인합니다. prompt, topic 본문, 비밀번호, API key, upstream header는 사고 보고서에 복사하지 않습니다.
