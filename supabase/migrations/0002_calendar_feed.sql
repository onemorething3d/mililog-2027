-- 2차: 통합 캘린더 · .ics 구독 피드 · TimeTree 가져오기

-- .ics 구독 URL 토큰 (사용자당 1개, 재발급 = 새 값으로 update)
-- GET /api/calendar/feed.ics?token=<ics_feed_token> 이 서비스 키로 이 값을 찾아 사용자를 정해요.
alter table public.service_profiles
  add column if not exists ics_feed_token text not null default encode(gen_random_bytes(24), 'hex');
create unique index if not exists service_profiles_ics_feed_token_idx
  on public.service_profiles (ics_feed_token);

-- 반복 일정에서 뺀 회차 (.ics EXDATE)
alter table public.calendar_events
  add column if not exists recurrence_exdates timestamptz[] not null default '{}';

-- calendar_feeds 테이블은 여러 피드(카테고리별)용으로 남겨 두고, 1차 구독은 service_profiles.ics_feed_token을 써요.
