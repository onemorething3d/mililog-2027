-- 4차: 달력 주 시작 요일 (기기 공통 설정 → 로그인 동기화)
-- 0 = 일요일 시작(일~토), 1 = 월요일 시작(월~일). 앱은 컬럼이 없으면 이 값만 빼고 저장해요.
alter table public.service_profiles
  add column if not exists week_starts_on smallint not null default 0
    check (week_starts_on in (0, 1));
