-- 3차: 로그인 · 기기 간 동기화
-- 지금까지 기기(localStorage `mililog:prefs:v1`)에만 있던 화면 설정을 service_profiles로 옮겨요.

-- 기본 연가 일수 (육군 18개월 24일). 앱은 0~365, 0.5일 단위까지 써요.
alter table public.service_profiles
  add column if not exists annual_leave_days numeric(4,1) not null default 24
    check (annual_leave_days >= 0 and annual_leave_days <= 365);

