# 밀리로그 2027 (mililog-2027)

![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)
![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![PWA](https://img.shields.io/badge/PWA-Offline%20First-5A0FC8)
![Supabase](https://img.shields.io/badge/Supabase-Optional-3ECF8E?logo=supabase&logoColor=white)

육군 병사를 위한 **오프라인 우선 복무 관리 모바일 웹앱(PWA)**입니다.
입대일만 입력하면 **전역일 · D-Day · 복무율 · 계급/호봉 · 다음 진급일**을 자동으로 계산해 주며, 서버 설정 없이 브라우저만 열어도 바로 사용할 수 있습니다. Supabase를 연결하면 군번 계정·기기 간 동기화와 `.ics` 캘린더 구독까지 사용할 수 있습니다.

[주요 기능](#주요-기능) · [빠른 시작](#빠른-시작) · [복무 계산 규칙](#복무-계산-규칙) · [Supabase 연결](#supabase-연결-선택) · [기술 스택 & 구조](#기술-스택--구조)

---

## 주요 기능

| 영역 | 주요 기능 |
| --- | --- |
| **홈 · 복무 계산** | 전역일, D-Day, 복무율, 현재 계급·호봉, 진급 타임라인, 조기진급·직접 지정·시뮬레이션 |
| **통합 캘린더** | 월간·날짜별 일정 관리, TimeTree `.ics` 가져오기(반복 일정 펼치기 + 키워드 자동 분류), `.ics` 구독 피드 내보내기 |
| **출타 관리** | 휴가(연가·위로·포상·외박) / 외출(정기·평일·포상) 기록, 날짜 기준 자동 상태 전환(예정 → 출타 중 → 다녀옴), 전투휴무 분류 |
| **상벌점 관리** | 상점·벌점 확정 및 계획 기록, 포상휴가 전환(`10점 = 1일`) 자동 계산 |
| **근무 관리** | 당직 · 식기근무 · 출장 · 초과근무 기록 및 누적 시간 관리 |
| **진급 평가** | 100점 만점 점수제 — 정신전력 `5` · 사격 `20` · 체력 `15`(달리기 `7`·윗몸 `4`·팔굽 `4`) · 화생방 `15` · 구급법 `15` · 소대장 평가 `30` |
| **계정 · 동기화** | 군번 + 비밀번호 가입/로그인, 중복 가입 방지, 복구 이메일 비밀번호 재설정 *(Supabase 연결 시)* |
| **오프라인 · 백업** | 인터넷이 끊겨도 로컬 저장소로 즉시 동작, 온라인 복귀 시 자동 병합·동기화, JSON 백업·복원 |
| **반응형 UI** | 모바일(하단 탭) · 태블릿(아이콘 레일, 2단) · PC(사이드바, 2단) 자동 전환 및 다크 모드 |

---

## 빠른 시작

```bash
npm install
npm run dev
```

브라우저에서 `http://localhost:3000`을 열면 바로 사용할 수 있습니다.

> [!TIP]
> `.env.local`이 없어도 모든 기능이 로컬 모드(`localStorage`)로 정상 동작합니다.

### 주요 명령어

| 명령 | 설명 |
| --- | --- |
| `npm run dev` | 개발 서버 실행 |
| `npm run typecheck` | TypeScript 타입 검사 |
| `npm run lint` | ESLint 검사 |
| `npm test` | 단위 테스트 (Vitest) |
| `npm run test:e2e` | 오프라인·동기화 E2E 테스트 (Playwright, 최초 1회 `npx playwright install chromium`) |
| `npm run build` | 프로덕션 빌드 |
| `npm run check` | `typecheck` + `lint` + `test` + `build` 일괄 실행 |

---

## 복무 계산 규칙

| 항목 | 규칙 | 예시 (`2026-02-02` 입대) |
| --- | --- | --- |
| **전역일** | 입대일 + 복무기간(기본 18개월) 전날 | `2027-08-01` |
| **진급일** | 매월 1일 (이병 `2` · 일병 `6` · 상병 `6`개월 누적) | 일병 `2026-05-01` · 상병 `2026-11-01` · 병장 `2027-05-01` |
| **호봉** | 계급을 단 달이 1호봉, 매월 1일 `+1` | `2026-12-10` → 상병 2호봉 |
| **복무율** | 복무한 날(입대일 포함) ÷ 총 복무일 | `312 / 546 = 57.14%` |
| **조기진급** | 계급별 `0~2`개월 단축 (전역일은 변동 없음) | 상병 `-1`개월 → `2026-10-01` |
| **직접 지정** | 계급별 진급일을 직접 입력하면 최우선 적용 | 진급 누락 등 예외 표현 가능 |

복무기간과 계급별 기간은 설정의 **고급** 메뉴에서 조정할 수 있습니다.

---

## Supabase 연결 (선택)

여러 기기 간 자동 동기화 · 군번 계정 로그인 · `.ics` 구독 URL을 쓰려면 Supabase 프로젝트를 연결하세요.

1. [Supabase](https://supabase.com)에서 새 프로젝트를 생성합니다 *(리전: **Northeast Asia (Seoul)** 권장)*.
2. SQL Editor 또는 `npx supabase link --project-ref <ref> && npx supabase db push`로 `supabase/migrations/` 파일을 순서대로 적용합니다.
3. **Authentication → Providers → Email**을 켜고 **Confirm email**과 공개 가입(`enable_signup`)을 끕니다.
   - 가입/로그인은 서버 API(`/api/auth/signup`, `/api/auth/login`)를 통해 군번 중복을 체크합니다.
   - 비밀번호 찾기 메일을 외부 사용자에게 보내려면 **Authentication → SMTP**에 Resend 등 외부 메일 서버를 연결하세요.
4. `.env.example`을 `.env.local`로 복사하고 아래 값을 입력합니다.

```bash
NEXT_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon public key>
SUPABASE_SERVICE_ROLE_KEY=<service role key>
```

> [!WARNING]
> `SUPABASE_SERVICE_ROLE_KEY`는 서버 전용 비밀 키입니다. 절대 `NEXT_PUBLIC_` 접두어를 붙이거나 클라이언트에 노출하지 마세요.

---

## 기술 스택 & 구조

- **프레임워크**: Next.js 16 (App Router, Turbopack) · React 19 · TypeScript (`strict`)
- **스타일**: Tailwind CSS v4 (다크 모드 자동)
- **백엔드/DB**: Supabase (PostgreSQL + Auth, 선택)
- **테스트**: Vitest · Playwright

```
src/
  app/                 # 화면 라우트 & API (홈, 설정, 캘린더, 출타, 상벌점, 근무, 진급 평가)
  components/          # 반응형 셸(모바일/태블릿/PC) 및 도메인 UI 컴포넌트
  lib/military/        # 복무·진급 계산 엔진 (순수 함수)
  lib/calendar/        # .ics 파싱 · 반복 일정 전개 · 구독 피드 생성
  lib/storage/         # 로컬 저장소 · Supabase 동기화 · 병합 · JSON 백업
  lib/supabase/        # Supabase 클라이언트 및 인증 헬퍼
supabase/migrations/   # DB 테이블 · RLS 마이그레이션 SQL
```

## 라이선스

[MIT License](./LICENSE)
