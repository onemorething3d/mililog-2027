-- 출타 세부 구분(정기/평일), 상벌심의 회차(YYYY-MM 1차/2차), 유효기간·부여 계급, 기본 신병위로일수
alter table public.leaves
  add column if not exists sub_type text,
  add column if not exists board_month text,
  add column if not exists board_round smallint check (board_round is null or board_round in (1, 2)),
  add column if not exists expires_on date,
  add column if not exists granted_rank text check (granted_rank is null or granted_rank in ('private', 'private_first_class', 'corporal', 'sergeant'));

alter table public.merit_points
  add column if not exists board_month text,
  add column if not exists board_round smallint check (board_round is null or board_round in (1, 2)),
  add column if not exists expires_on date;

alter table public.service_profiles
  add column if not exists recruit_consolation_days numeric(4,1) not null default 4 check (recruit_consolation_days >= 0);
