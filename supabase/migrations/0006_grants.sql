-- Supabase SQL Editor에서 직접 실행한 경우에도 authenticated / service_role이 테이블에 접근할 수 있도록 권한 부여
grant usage on schema public to anon, authenticated, service_role;
grant select, insert, update, delete on all tables in schema public to authenticated, service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;
