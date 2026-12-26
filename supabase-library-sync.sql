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
  text_limits jsonb;
  numeric_fields text[];
  record_keys text[];
  deleted_ids jsonb;
  trim_chars constant text := U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF';
  payload_bytes integer;
  compact_bytes integer;
  active_count integer;
  deleted_count integer;
  link text;
  link_parts text[];
  hostname text;
  address text;
  ipv4_suffix text[];
begin
  if owner_id is null or owner_id is distinct from expected_user_id then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if expected_revision is null or expected_revision < 0 or mutation_id is null
     or pg_catalog.jsonb_typeof(incoming_payload) is distinct from 'object' then
    raise exception 'Invalid library backup or revision' using errcode = '22023';
  end if;

  -- Allow headroom for jsonb's whitespace over the client's compact 8 MiB JSON limit.
  payload_bytes := pg_catalog.octet_length(incoming_payload::text);
  if payload_bytes > 10 * 1024 * 1024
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
  -- jsonb prints a space after each colon and comma. The root and deleted
  -- objects have 14 such spaces. Count the others without touching string data.
  compact_bytes := payload_bytes - 14;
  for collection, text_limits, numeric_fields in
    select kind, '{"id":160,"key":1050,"title":250,"region":2,"edition":100}'::jsonb || limits, numbers
    from (values
      ('copies', '{"format":5,"isbn":13,"purchasedOn":10,"platform":100,"url":2048}'::jsonb, array['volume','cents']),
      ('bookmarks', '{"position":7,"location":80,"note":600,"platform":100,"url":2048}'::jsonb, array['volume']),
      ('ranges', '{}'::jsonb, array['volume','through'])
    ) as allowed (kind, limits, numbers)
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
         or pg_catalog.char_length(deleted.id #>> '{}')
            + pg_catalog.regexp_count((deleted.id #>> '{}') collate pg_catalog."C", U&'[\+010000-\+10FFFF]') > 160
         or (deleted.id #>> '{}') = ''
         or (deleted.id #>> '{}') <> pg_catalog.btrim(deleted.id #>> '{}', trim_chars)
    ) or exists (
      select 1
      from pg_catalog.jsonb_array_elements(incoming_payload -> collection) as active(item)
      where pg_catalog.jsonb_typeof(active.item) is distinct from 'object'
         or pg_catalog.jsonb_typeof(active.item -> 'id') is distinct from 'string'
    ) then
      raise exception 'Invalid library backup identifiers' using errcode = '22023';
    end if;

    select pg_catalog.array_agg(key) || numeric_fields into record_keys
      from pg_catalog.jsonb_object_keys(text_limits) as allowed(key);
    active_count := pg_catalog.jsonb_array_length(incoming_payload -> collection);
    deleted_count := pg_catalog.jsonb_array_length(deleted_ids);
    compact_bytes := compact_bytes - active_count * (2 * pg_catalog.cardinality(record_keys) - 1)
      - greatest(active_count - 1, 0) - greatest(deleted_count - 1, 0);

    if exists (
      select 1 from (
        select item ->> 'id' as id from pg_catalog.jsonb_array_elements(incoming_payload -> collection) as a(item)
        union all
        select id from pg_catalog.jsonb_array_elements_text(deleted_ids) as d(id)
      ) as ids group by id having count(*) > 1
    ) or exists (
      select 1 from pg_catalog.jsonb_array_elements(incoming_payload -> collection) as active(item)
      where not (active.item ?& record_keys)
    ) then
      raise exception 'Incomplete or duplicate library record' using errcode = '22023';
    end if;

    if exists (
      select 1
      from pg_catalog.jsonb_array_elements(incoming_payload -> collection) as active(item)
      cross join lateral pg_catalog.jsonb_each(active.item) as field(name,value)
      cross join lateral (select field.value #>> '{}' as value) as text_value
      where case
        when text_limits ? field.name
          then pg_catalog.jsonb_typeof(field.value) <> 'string'
            or text_value.value <> pg_catalog.btrim(text_value.value, trim_chars)
            or pg_catalog.char_length(text_value.value)
               + pg_catalog.regexp_count(text_value.value collate pg_catalog."C", U&'[\+010000-\+10FFFF]')
               > (text_limits ->> field.name)::integer
            or (field.name in ('id','title','edition','location') and text_value.value = '')
        when field.name = any(numeric_fields)
          then case
            when field.value = 'null'::jsonb then field.name = 'through'
            when pg_catalog.jsonb_typeof(field.value) <> 'number' then true
            else field.value::numeric <> pg_catalog.trunc(field.value::numeric)
              or case when field.name = 'cents' then field.value::numeric not between 0 and 10000000000
                      else field.value::numeric not between 1 and 9999 end
          end
        else true
      end
    ) then
      raise exception 'Invalid library record fields' using errcode = '22023';
    end if;

    if exists (
      select 1 from pg_catalog.jsonb_array_elements(incoming_payload -> collection) as active(item)
      where active.item ->> 'region' not in ('TW','JP')
        or (collection = 'copies' and (
          active.item ->> 'format' not in ('paper','ebook')
          or case when active.item ->> 'purchasedOn' = '' then active.item ->> 'cents' is not null
                  else active.item ->> 'purchasedOn' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' end
          or case
            when active.item ->> 'isbn' = '' then false
            when active.item ->> 'isbn' !~ '^97[89][0-9]{10}$' or active.item ->> 'isbn' like '9790%' then true
            else (select sum(pg_catalog.substr(active.item ->> 'isbn', digit, 1)::integer
                         * case when digit % 2 = 0 then 3 else 1 end)
                  from pg_catalog.generate_series(1,13) as digit) % 10 <> 0
          end
        ))
        or (collection = 'bookmarks' and (
          active.item ->> 'position' not in ('page','chapter')
          or case when active.item ->> 'position' = 'page' then
            case when active.item ->> 'location' !~ '^[0-9]+$' then true
                 else (active.item ->> 'location')::numeric not between 1 and 9007199254740991 end
          else false end
        ))
    ) then
      raise exception 'Invalid library record values' using errcode = '22023';
    end if;

    if collection = 'copies' then
      begin
        perform pg_catalog.make_date(pg_catalog.substr(purchased_on,1,4)::integer,
          pg_catalog.substr(purchased_on,6,2)::integer,pg_catalog.substr(purchased_on,9,2)::integer)
        from pg_catalog.jsonb_array_elements(incoming_payload -> collection) as active(item)
        cross join lateral (select active.item ->> 'purchasedOn' as purchased_on) as purchase
        where purchased_on <> '';
      exception when datetime_field_overflow then
        raise exception 'Invalid library purchase date' using errcode = '22023';
      end;
    end if;

    -- The normalized client keeps only serialized HTTPS links with no user info
    -- or port. Validate the authority and reject paths the browser would rewrite.
    for link in
      select item ->> 'url' from pg_catalog.jsonb_array_elements(incoming_payload -> collection) as active(item)
      where item ->> 'url' <> ''
    loop
      link_parts := pg_catalog.regexp_match(link collate pg_catalog."C", '^https://([^/]+)(/[^?#]*)([?][^#]*)?(#.*)?$');
      if link_parts is null or (link collate pg_catalog."C") !~ '^[!-~]+$'
         or pg_catalog.translate(link_parts[2], '"<>^{}' || pg_catalog.chr(92) || pg_catalog.chr(96), '') <> link_parts[2]
         or pg_catalog.translate(link_parts[3], '"<>''', '') <> link_parts[3]
         or pg_catalog.translate(link_parts[4], '"<>' || pg_catalog.chr(96), '') <> link_parts[4]
         or link_parts[2] ~* '(^|/)(\.|%2e){1,2}(/|$)' then
        raise exception 'Invalid library link' using errcode = '22023';
      end if;
      hostname := link_parts[1];
      begin
        if hostname ~ '^\[[0-9a-f:]+\]$' then
          hostname := pg_catalog.substr(hostname,2,pg_catalog.char_length(hostname)-2);
          address := pg_catalog.host(hostname::inet);
          -- PostgreSQL displays embedded IPv4 in dotted decimal. WHATWG uses hex.
          ipv4_suffix := pg_catalog.regexp_match(address,'([0-9]+)\.([0-9]+)\.([0-9]+)\.([0-9]+)$');
          if ipv4_suffix is not null then
            address := pg_catalog.regexp_replace(address,'[0-9]+(\.[0-9]+){3}$',
              pg_catalog.to_hex(ipv4_suffix[1]::integer * 256 + ipv4_suffix[2]::integer) || ':' ||
              pg_catalog.to_hex(ipv4_suffix[3]::integer * 256 + ipv4_suffix[4]::integer));
          end if;
          if pg_catalog.family(hostname::inet) <> 6 or address <> hostname then
            raise exception 'Invalid library link host' using errcode = '22023';
          end if;
        elsif pg_catalog.translate(hostname, '#%/:<>?@[]^|' || pg_catalog.chr(92), '') <> hostname
              or pg_catalog.lower(hostname collate pg_catalog."C") <> hostname
              or (case when hostname ~ '(^|\.)([0-9]+|0x[0-9a-f]*)\.?$'
                       then pg_catalog.host(hostname::inet) <> hostname else false end) then
          raise exception 'Invalid library link host' using errcode = '22023';
        end if;
      exception when invalid_text_representation then
        raise exception 'Invalid library link host' using errcode = '22023';
      end;
    end loop;
  end loop;

  if compact_bytes > 8 * 1024 * 1024 then
    raise exception 'Library backup exceeds 8 MiB' using errcode = '22023';
  end if;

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
