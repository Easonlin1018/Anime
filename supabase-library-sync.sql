begin;

create table if not exists public.anime_tracker_library (
  user_id uuid primary key references auth.users(id) on delete cascade,
  payload jsonb not null,
  updated_at timestamptz not null default now(),
  revision bigint not null default 1,
  last_mutation_id uuid
);

alter table public.anime_tracker_library enable row level security;

drop policy if exists "users read own library payload" on public.anime_tracker_library;
create policy "users read own library payload"
on public.anime_tracker_library for select to authenticated
using ((select auth.uid()) = user_id);

revoke all on public.anime_tracker_library from public, anon, authenticated;
grant select on public.anime_tracker_library to authenticated;

create or replace function public.anime_tracker_library_compare_and_save(
  expected_user_id uuid,
  expected_revision bigint,
  incoming_payload jsonb,
  mutation_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  owner_id uuid := auth.uid();
  saved public.anime_tracker_library%rowtype;
  collection text;
  string_fields text[];
  numeric_fields text[];
  deleted_ids jsonb;
begin
  if owner_id is null or owner_id is distinct from expected_user_id then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if expected_revision is null or expected_revision < 0 or mutation_id is null
     or pg_catalog.jsonb_typeof(incoming_payload) is distinct from 'object' then
    raise exception 'Invalid library backup or revision' using errcode = '22023';
  end if;

  -- Allow headroom for jsonb's whitespace over the client's compact 8 MiB JSON limit.
  if pg_catalog.octet_length(incoming_payload::text) > 10 * 1024 * 1024
     or incoming_payload ->> 'schema' is distinct from 'anime-tracker-books/1'
     or pg_catalog.jsonb_typeof(incoming_payload -> 'deleted') is distinct from 'object' then
    raise exception 'Invalid library backup or revision' using errcode = '22023';
  end if;

  if incoming_payload - array['schema','copies','bookmarks','ranges','deleted'] <> '{}'::jsonb
     or (incoming_payload -> 'deleted') - array['copies','bookmarks','ranges'] <> '{}'::jsonb then
    raise exception 'Invalid library backup fields' using errcode = '22023';
  end if;

  -- The client canonicalizes legacy local books before upload. Every wire
  -- record is complete, even when its optional values are empty or null.
  for collection, string_fields, numeric_fields in
    select * from (values
      ('copies', array['format','isbn','purchasedOn','platform','url'], array['volume','cents']),
      ('bookmarks', array['position','location','note','platform','url'], array['volume']),
      ('ranges', array[]::text[], array['volume','through'])
    ) as allowed (collection, string_fields, numeric_fields)
  loop
    deleted_ids := incoming_payload -> 'deleted' -> collection;
    if pg_catalog.jsonb_typeof(incoming_payload -> collection) is distinct from 'array'
       or pg_catalog.jsonb_typeof(deleted_ids) is distinct from 'array' then
      raise exception 'Invalid library backup arrays' using errcode = '22023';
    end if;

    if exists (
      select 1
      from pg_catalog.jsonb_array_elements(deleted_ids) as deleted(id)
      where pg_catalog.jsonb_typeof(deleted.id) <> 'string'
         or pg_catalog.char_length(deleted.id #>> '{}') > 160
         or (deleted.id #>> '{}') !~ '[^[:space:]]'
    ) or exists (
      select 1
      from pg_catalog.jsonb_array_elements(incoming_payload -> collection) as active(item)
      where pg_catalog.jsonb_typeof(active.item) is distinct from 'object'
         or pg_catalog.jsonb_typeof(active.item -> 'id') is distinct from 'string'
         or pg_catalog.char_length(active.item ->> 'id') > 160
         or (active.item ->> 'id') !~ '[^[:space:]]'
    ) then
      raise exception 'Invalid library backup identifiers' using errcode = '22023';
    end if;

    if exists (
      select 1 from (
        select item ->> 'id' as id from pg_catalog.jsonb_array_elements(incoming_payload -> collection) as a(item)
        union all
        select id from pg_catalog.jsonb_array_elements_text(deleted_ids) as d(id)
      ) as ids group by id having count(*) > 1 or id ~ '^[[:space:]]|[[:space:]]$'
    ) or exists (
      select 1 from pg_catalog.jsonb_array_elements(incoming_payload -> collection) as active(item)
      where not (active.item ?& (array['id','key','title','region','edition'] || string_fields || numeric_fields))
        or active.item ->> 'region' not in ('TW','JP')
        or (active.item ->> 'title') !~ '[^[:space:]]'
        or (active.item ->> 'edition') !~ '[^[:space:]]'
        or (active.item ->> 'volume') !~ '^[1-9][0-9]{0,3}$'
        or (collection = 'copies' and (
              active.item ->> 'format' not in ('paper','ebook')
              or ((active.item ->> 'cents') is not null and (
                (active.item ->> 'cents') !~ '^[0-9]{1,11}$'
                or (active.item ->> 'purchasedOn') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
              ))
            ))
        or (collection = 'bookmarks' and (
              active.item ->> 'position' not in ('page','chapter')
              or (active.item ->> 'location') !~ '[^[:space:]]'
              or pg_catalog.char_length(active.item ->> 'note') > 600
            ))
        or (collection = 'ranges' and coalesce(active.item ->> 'through','') !~ '^[1-9][0-9]{0,3}$')
    ) then
      raise exception 'Incomplete or duplicate library record' using errcode = '22023';
    end if;

    if exists (
      select 1
      from pg_catalog.jsonb_array_elements(incoming_payload -> collection) as active(item)
      cross join lateral pg_catalog.jsonb_each(active.item) as field(name,value)
      where case
        when field.name = any(array['id','key','title','region','edition'] || string_fields)
          then pg_catalog.jsonb_typeof(field.value) <> 'string'
        when field.name = any(numeric_fields)
          then pg_catalog.jsonb_typeof(field.value) not in ('number','null')
        else true
      end
    ) then
      raise exception 'Invalid library record fields' using errcode = '22023';
    end if;
  end loop;

  -- Every previously known ID must still be accounted for, including
  -- tombstones. A truncated local snapshot is never a request to erase a shelf.
  if expected_revision > 0 then
    select * into saved from public.anime_tracker_library as backup
      where backup.user_id = owner_id and backup.revision = expected_revision;
    if found then
      foreach collection in array array['copies','bookmarks','ranges'] loop
        if exists (
          (select item ->> 'id' from pg_catalog.jsonb_array_elements(saved.payload -> collection) as a(item)
           union all select * from pg_catalog.jsonb_array_elements_text(saved.payload -> 'deleted' -> collection))
          except
          (select item ->> 'id' from pg_catalog.jsonb_array_elements(incoming_payload -> collection) as a(item)
           union all select * from pg_catalog.jsonb_array_elements_text(incoming_payload -> 'deleted' -> collection))
        ) then
          raise exception 'Missing library record or tombstone' using errcode = '22023';
        end if;
      end loop;
    end if;
  end if;

  if expected_revision = 0 then
    insert into public.anime_tracker_library (user_id,payload,revision,last_mutation_id)
    values (owner_id,incoming_payload,1,mutation_id)
    on conflict (user_id) do nothing
    returning * into saved;
  else
    update public.anime_tracker_library as backup
      set payload = incoming_payload,
          revision = backup.revision + 1,
          last_mutation_id = mutation_id,
          updated_at = pg_catalog.now()
      where backup.user_id = owner_id and backup.revision = expected_revision
        and backup.last_mutation_id is distinct from mutation_id
      returning * into saved;
  end if;
  if found then
    return pg_catalog.jsonb_build_object('status','saved','revision',saved.revision);
  end if;

  select * into saved from public.anime_tracker_library as backup where backup.user_id = owner_id;
  if found and saved.last_mutation_id = mutation_id and saved.payload = incoming_payload then
    return pg_catalog.jsonb_build_object('status','saved','revision',saved.revision);
  end if;
  return pg_catalog.jsonb_build_object('status','conflict','revision',coalesce(saved.revision,0));
end;
$function$;

revoke all on function public.anime_tracker_library_compare_and_save(uuid,bigint,jsonb,uuid)
  from public, anon, authenticated;
grant execute on function public.anime_tracker_library_compare_and_save(uuid,bigint,jsonb,uuid) to authenticated;

commit;
