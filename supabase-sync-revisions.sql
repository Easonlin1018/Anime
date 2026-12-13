begin;

alter table public.anime_tracker_payloads
  add column if not exists revision bigint not null default 1,
  add column if not exists last_mutation_id uuid;

-- Older clients can still read their own cloud backup. Writes from every client
-- must pass the revision check, so an old device cannot overwrite newer data.
revoke all on public.anime_tracker_payloads from public, anon, authenticated;
grant select on public.anime_tracker_payloads to authenticated;

create or replace function public.anime_tracker_compare_and_save(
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
  saved public.anime_tracker_payloads%rowtype;
begin
  if owner_id is null or owner_id is distinct from expected_user_id then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if expected_revision is null or expected_revision < 0 or mutation_id is null
     or pg_catalog.jsonb_typeof(incoming_payload) is distinct from 'object'
     or pg_catalog.jsonb_typeof(incoming_payload -> 'anime_list_v8_8') is distinct from 'array'
     or pg_catalog.jsonb_typeof(incoming_payload -> 'works') is distinct from 'array' then
    raise exception 'Invalid tracker backup or revision' using errcode = '22023';
  end if;

  if expected_revision = 0 then
    insert into public.anime_tracker_payloads (user_id,payload,revision,last_mutation_id)
    values (owner_id,incoming_payload,1,mutation_id)
    on conflict (user_id) do nothing
    returning * into saved;
  else
    update public.anime_tracker_payloads as backup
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

  select * into saved from public.anime_tracker_payloads as backup where backup.user_id = owner_id;
  if found and saved.last_mutation_id = mutation_id and saved.payload = incoming_payload then
    return pg_catalog.jsonb_build_object('status','saved','revision',saved.revision);
  end if;
  return pg_catalog.jsonb_build_object('status','conflict','revision',coalesce(saved.revision,0));
end;
$function$;

revoke all on function public.anime_tracker_compare_and_save(uuid,bigint,jsonb,uuid) from public, anon, authenticated;
grant execute on function public.anime_tracker_compare_and_save(uuid,bigint,jsonb,uuid) to authenticated;

commit;
