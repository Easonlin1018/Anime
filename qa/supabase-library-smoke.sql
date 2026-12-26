-- Run only on the isolated test project after applying supabase-library-sync.sql.
-- No password, email, JWT, or real account. Nothing is committed.
begin;

do $preflight$
begin
  if exists (select from pg_catalog.pg_trigger where tgrelid = 'auth.users'::regclass and not tgisinternal and tgenabled <> 'D') then
    raise exception 'Test requires an isolated project without custom user hooks';
  end if;
end;
$preflight$;

select set_config('shelf_qa.first', gen_random_uuid()::text, true) is not null as first_ready,
       set_config('shelf_qa.second', gen_random_uuid()::text, true) is not null as second_ready;
insert into auth.users(id) values (current_setting('shelf_qa.first')::uuid), (current_setting('shelf_qa.second')::uuid);
set local role authenticated;

do $exercise$
declare
  reader uuid := current_setting('shelf_qa.first');
  other_reader uuid := current_setting('shelf_qa.second');
  mutation uuid := gen_random_uuid();
  result jsonb;
  invalid_shelf jsonb;
  shelf jsonb := '{
    "schema": "anime-tracker-books/1",
    "copies": [{"id":"a","key":"","title":"QA","region":"TW","edition":"1","volume":1,"format":"paper","isbn":"","cents":31775,"purchasedOn":"2026-12-01","platform":"","url":""}],
    "bookmarks": [{"id":"b","key":"","title":"QA","region":"TW","edition":"1","volume":1,"position":"page","location":"49","note":"QA","platform":"","url":""}],
    "ranges": [],
    "deleted": {"copies":[],"bookmarks":[],"ranges":[]}
  }';
begin
  perform set_config('request.jwt.claim.sub', reader::text, true);
  result := public.anime_tracker_library_compare_and_save(reader,0,shelf,mutation);
  if result is distinct from '{"status":"saved","revision":1}'::jsonb then raise exception 'Initial write failed'; end if;
  if result is distinct from public.anime_tracker_library_compare_and_save(reader,0,shelf,mutation) then
    raise exception 'Retry duplicated';
  end if;
  if not exists (select from public.anime_tracker_library where user_id=reader and revision=1 and payload=shelf) then
    raise exception 'Shelf readback failed';
  end if;
  result := public.anime_tracker_library_compare_and_save(reader,0,shelf,gen_random_uuid());
  if result is distinct from '{"status":"conflict","revision":1}'::jsonb then raise exception 'Stale write accepted'; end if;
  begin
    perform public.anime_tracker_library_compare_and_save(reader,1,jsonb_set(shelf,'{copies}','[]'),gen_random_uuid());
    raise exception 'Truncated shelf accepted';
  exception when invalid_parameter_value then null;
  end;
  for invalid_shelf in
    values (jsonb_set(shelf,'{copies,0,purchasedOn}','"2026-02-30"')),
           (jsonb_set(shelf,'{bookmarks,0,location}','"almost fifty"'))
  loop
    begin
      perform public.anime_tracker_library_compare_and_save(reader,1,invalid_shelf,gen_random_uuid());
      raise exception 'Invalid date or page bookmark accepted';
    exception when invalid_parameter_value then null;
    end;
  end loop;
  if not exists (select from public.anime_tracker_library
      where user_id=reader and revision=1 and payload=shelf and last_mutation_id=mutation) then
    raise exception 'Invalid writes changed the shelf';
  end if;
  perform set_config('request.jwt.claim.sub', other_reader::text, true);
  if exists (select from public.anime_tracker_library where user_id=reader) then raise exception 'Unexpected access'; end if;
  begin
    perform public.anime_tracker_library_compare_and_save(reader,1,shelf,gen_random_uuid());
    raise exception 'Cross-account write succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.anime_tracker_library set revision=2 where user_id=reader;
    raise exception 'Direct writes not revoked';
  exception when insufficient_privilege then null;
  end;
end;
$exercise$;

reset role;
rollback;

select 'passed' as library_sql_smoke,
       not has_table_privilege('anon','public.anime_tracker_library','select') as anonymous_read_denied,
       not has_function_privilege('anon','public.anime_tracker_library_compare_and_save(uuid,bigint,jsonb,uuid)','execute') as anonymous_write_denied,
       (select relrowsecurity from pg_catalog.pg_class where oid='public.anime_tracker_library'::regclass) as rls_enabled;
