-- 밀리로그 초기 스키마
-- 모든 테이블은 auth.users 기준 개인 데이터이고, RLS로 본인 행만 읽고 쓸 수 있어요.

create extension if not exists pgcrypto;

-- 공통: updated_at 자동 갱신 ------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- 1. 복무 프로필 -----------------------------------------------------------------
create table public.service_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  nickname text,
  branch text not null default 'army' check (branch in ('army')),
  enlistment_date date not null,
  service_months smallint not null default 18 check (service_months between 1 and 60),
  -- {"private":2,"private_first_class":6,"corporal":6}
  rank_months jsonb not null default '{"private":2,"private_first_class":6,"corporal":6}'::jsonb,
  -- {"corporal":1,"sergeant":2}  (0~2)
  early_promotion jsonb not null default '{}'::jsonb,
  -- {"sergeant":"2027-02-01"}
  custom_promotion_dates jsonb not null default '{}'::jsonb,
  unit_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. 출타 (휴가·외출·외박) ----------------------------------------------------------
create table public.leaves (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  type text not null check (type in ('annual','consolation','reward','petition','outing','overnight','other')),
  status text not null default 'planned' check (status in ('planned','approved','used','cancelled')),
  direction text not null default 'used' check (direction in ('granted','used')),
  days numeric(5,1) check (days is null or days >= 0),
  hours numeric(5,1) check (hours is null or hours >= 0),
  start_date date,
  end_date date,
  merit_conversion_id uuid,
  reason text,
  memo text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint leaves_period check (end_date is null or start_date is null or end_date >= start_date)
);
create index leaves_user_start_idx on public.leaves (user_id, start_date);

-- 3. 상점 ----------------------------------------------------------------------
create table public.merit_points (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('earn','deduct','convert')),
  points integer not null,
  occurred_on date not null default current_date,
  reason text,
  converted_leave_days numeric(4,1),
  memo text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint merit_points_sign check (
    (kind = 'earn' and points > 0) or (kind in ('deduct','convert') and points < 0)
  ),
  -- 상점 10점 → 포상휴가 1일
  constraint merit_points_convert check (
    kind <> 'convert' or (converted_leave_days is not null and -points = converted_leave_days * 10)
  )
);
create index merit_points_user_date_idx on public.merit_points (user_id, occurred_on);

alter table public.leaves
  add constraint leaves_merit_conversion_fk
  foreign key (merit_conversion_id) references public.merit_points (id) on delete set null;

-- 4. 근무 · 출장 · 초과근무 --------------------------------------------------------
create table public.duties (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('duty','business_trip','overtime')),
  title text not null,
  start_at timestamptz not null,
  end_at timestamptz,
  minutes integer check (minutes is null or minutes >= 0),
  location text,
  memo text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint duties_period check (end_at is null or end_at >= start_at)
);
create index duties_user_start_idx on public.duties (user_id, start_at);

-- 5. 진급시험 -------------------------------------------------------------------
create table public.promotion_exams (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  subject text not null check (subject in ('marksmanship','physical','cbrn','first_aid','mental_readiness')),
  target_rank text not null check (target_rank in ('private_first_class','corporal','sergeant')),
  taken_on date,
  grade text check (grade in ('special','first','second','third','fail')),
  passed boolean,
  score numeric(6,1),
  memo text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index promotion_exams_user_idx on public.promotion_exams (user_id, target_rank, subject);

-- 6. 캘린더 --------------------------------------------------------------------
create table public.calendar_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null,
  description text,
  location text,
  all_day boolean not null default false,
  start_at timestamptz not null,
  end_at timestamptz,
  recurrence_rule text,
  category text not null default 'personal'
    check (category in ('personal','leave','duty','exam','promotion','other')),
  linked_table text check (linked_table in ('leaves','duties','promotion_exams')),
  linked_id uuid,
  source text not null default 'mililog' check (source in ('mililog','timetree','ics_import')),
  external_uid text,
  external_updated_at timestamptz,
  export_to_ics boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint calendar_events_period check (end_at is null or end_at >= start_at)
);
create index calendar_events_user_start_idx on public.calendar_events (user_id, start_at);
-- .ics 임포트 중복 방지 (같은 출처의 같은 UID는 한 번만)
create unique index calendar_events_external_uid_idx
  on public.calendar_events (user_id, source, external_uid)
  where external_uid is not null;

-- .ics 구독 피드 토큰 (TimeTree·구글 캘린더에서 URL로 구독)
create table public.calendar_feeds (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  token text not null unique default encode(gen_random_bytes(24), 'hex'),
  name text not null default '밀리로그',
  include_categories text[] not null default array['personal','leave','duty','exam','promotion','other'],
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 트리거 · RLS ------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'service_profiles','leaves','merit_points','duties','promotion_exams','calendar_events','calendar_feeds'
  ]
  loop
    execute format(
      'create trigger %I before update on public.%I for each row execute function public.set_updated_at()',
      t || '_set_updated_at', t
    );
    execute format('alter table public.%I enable row level security', t);
    execute format(
      'create policy %I on public.%I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))',
      t || '_owner', t
    );
  end loop;
end;
$$;

-- 상점 잔액·포상휴가 전환 가능 일수 뷰
create view public.merit_balances
with (security_invoker = true)
as
select
  user_id,
  coalesce(sum(points), 0)::integer as balance,
  (coalesce(sum(points), 0) / 10)::integer as convertible_leave_days
from public.merit_points
group by user_id;
