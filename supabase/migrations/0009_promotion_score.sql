-- 9차: 진급 점수제 (100점 만점)
--
-- 정신전력 5 · 사격 20 · 체력 15(달리기 7 · 윗몸일으키기 4 · 팔굽혀펴기 4) · 화생방 15 · 구급법 15 · 소대장 평가(평소행실) 30
-- 일병→상병 60점 이상, 상병→병장 70점 이상(조기진급 80점 이상), 이병→일병 자동진급
--
-- 1) promotion_exams.subject에 'conduct'(소대장 평가·평소행실) 추가
-- 2) details jsonb: 체력 세부 점수 {"run":7,"situp":4,"pushup":3.5}
-- 3) title text: 항목 이름을 바꿔 쓸 때 (예: "소대장 평가")
-- score 컬럼은 그대로 쓰고, 이제 "과목 배점 안의 점수"를 뜻해요.
--
-- 앱은 이 마이그레이션 전 DB에서도 동작해요: 소대장 평가·체력 세부 점수·항목 이름이 든 기록만 서버에 못 올리고
-- (이 기기에는 남아요) 동기화 상태에 안내를 보여 줘요.

alter table public.promotion_exams drop constraint if exists promotion_exams_subject_check;
alter table public.promotion_exams
  add constraint promotion_exams_subject_check
  check (subject in ('marksmanship','physical','cbrn','first_aid','mental_readiness','conduct'));

alter table public.promotion_exams
  add column if not exists details jsonb,
  add column if not exists title text;

alter table public.promotion_exams drop constraint if exists promotion_exams_score_range;
alter table public.promotion_exams
  add constraint promotion_exams_score_range check (score is null or score >= 0) not valid;
