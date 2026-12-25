-- 10차: 군번 계정
--
-- 가입은 군번 · 이름 · 이메일(비밀번호 찾기용) · 비밀번호로 해요. Auth 계정의 email은 실제 이메일이고,
-- 군번은 이 표에 따로 두어 같은 군번으로 두 번 가입하지 못하게 막아요(primary key).
-- 로그인할 때 서버(/api/auth/login)가 군번으로 이메일을 찾아 로그인해 주므로, 다른 사람의 이메일이 화면에 드러나지 않아요.
--
-- 예전에 군번만으로 만든 계정(sn-<숫자>@users.mililog.vercel.app)도 그대로 로그인되고,
-- 처음 로그인할 때 이 표에 군번이 등록돼요.
--
-- 이 표는 서버(service_role)만 읽고 써요. 앱(authenticated)에는 권한을 주지 않아요.

create table if not exists public.account_service_numbers (
  service_number text primary key check (service_number ~ '^[0-9]{2}-[0-9]{5,10}$'),
  user_id uuid not null unique references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.account_service_numbers enable row level security;
revoke all on public.account_service_numbers from anon, authenticated;
grant select, insert, update, delete on public.account_service_numbers to service_role;
