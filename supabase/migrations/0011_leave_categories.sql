-- 11차: 출타 2단계 분류 (휴가 / 외출)
--
-- 화면·집계는 대분류 휴가(연가·위로·포상·외박 + 예전 청원·기타) / 외출(정기·평일·포상)로 묶어요.
-- 저장 구조(type·sub_type)는 그대로이고, 외출에 포상외출(sub_type = 'reward')이 새로 생겨요.
--   외출: regular(정기) · weekday(평일) · reward(포상) — 예전 other·null은 정기외출로 봐요
--   외박: regular(정기) · other(기타)
--   위로: recruit(신병위로) · unit(근무지 위로) · other(기타)
-- 포상외출은 휴가 일수·포상휴가 18일 한도·정기외출/외박 횟수에 들어가지 않아요.

-- 예전에 "기타 외출"로 저장된 포상외출을 포상외출로 옮겨요 (updated_at을 올려 기기 동기화에도 반영)
update public.leaves
set sub_type = 'reward', updated_at = now()
where type = 'outing'
  and (sub_type is null or sub_type = 'other')
  and reason ~ '포상\s*외출';

alter table public.leaves drop constraint if exists leaves_sub_type_check;
alter table public.leaves
  add constraint leaves_sub_type_check
  check (sub_type is null or sub_type in ('regular', 'weekday', 'recruit', 'unit', 'reward', 'other'));

notify pgrst, 'reload schema';
