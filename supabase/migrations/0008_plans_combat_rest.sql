-- 8차: 계획(예정) 상·벌점, 전투휴무 일정 분류
--
-- 1) merit_points.planned: 아직 받지 않은 "계획" 상점·벌점. 잔액에는 안 넣고 예상 잔액에만 더해요.
--    (계획 포상·위로휴가는 기존 leaves.status = 'planned' + direction = 'granted'로 저장해서 컬럼이 필요 없어요.)
-- 2) calendar_events.category에 'rest'(전투휴무 · 출근하지 않는 날, 휴가 일수 차감 없음) 추가
--
-- 앱은 이 마이그레이션 전 DB에서도 동작해요: 계획 상점·전투휴무 일정만 서버에 못 올리고(이 기기에는 남아요)
-- 동기화 상태에 "마이그레이션 0008 필요"를 보여 줘요.

alter table public.merit_points
  add column if not exists planned boolean not null default false;

alter table public.calendar_events drop constraint if exists calendar_events_category_check;
alter table public.calendar_events
  add constraint calendar_events_category_check
  check (category in ('personal','leave','duty','exam','promotion','rest','other'));

-- 상점 잔액 뷰는 확정 내역만 더해요.
create or replace view public.merit_balances
with (security_invoker = true)
as
select
  user_id,
  coalesce(sum(points) filter (where not planned), 0)::integer as balance,
  (coalesce(sum(points) filter (where not planned), 0) / 10)::integer as convertible_leave_days
from public.merit_points
group by user_id;

grant select on public.merit_balances to authenticated, service_role;
