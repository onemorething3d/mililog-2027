-- 근무 종류에 식기근무(mess_duty) 추가
alter table public.duties drop constraint if exists duties_kind_check;
alter table public.duties
  add constraint duties_kind_check check (kind in ('duty','mess_duty','business_trip','overtime'));
