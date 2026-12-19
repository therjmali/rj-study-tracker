-- v23.3.0 — Cloud Sync Scale, Accurate Quota Accounting & Fast Size Metadata.
--
-- Fixes:
--   1. Raises limits so large syllabi sync directly as plain JSON (100% compatible with older apps)
--      while supporting transparent gzip/chunked sections:
--        • max_section:  4 MB  → 16 MB
--        • max_account: 12 MB  → 64 MB
--        • max_count:   40     → 200
--   2. Fixes sync_push quota bug where updating an existing section added the new size WITHOUT
--      subtracting the old section's size (causing false account_quota_exceeded errors).
--   3. Stores cached `bytes` on `sync_sections` and `sync_revisions` so sync_pull and
--      sync_revisions_list no longer de-TOAST megabytes of JSONB on every poll.
--   4. Returns `limits` in sync_pull/sync_push and `bytes`/`limit` in rejected entries (additive;
--      older app versions safely ignore unknown fields).
--   5. Adds a 48 MB soft cap on per-user revision history (always keeping the 3 newest snapshots)
--      so the Supabase free-tier database stays healthy.
--
-- Safe to run more than once (idempotent). Run AFTER supabase/schema.sql.

alter table public.sync_sections  add column if not exists bytes integer not null default 0;
alter table public.sync_revisions add column if not exists bytes integer not null default 0;

-- Backfill cached byte sizes once for existing rows.
update public.sync_sections
  set bytes = octet_length(value::text)
  where bytes = 0;

update public.sync_revisions
  set bytes = octet_length(snapshot::text)
  where bytes = 0;

create or replace function public._sync_limits()
returns jsonb
language sql
immutable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'maxSectionBytes', 16 * 1024 * 1024,
    'maxAccountBytes', 64 * 1024 * 1024,
    'maxSections',     200,
    'supportsChunks',  true
  )
$$;

create or replace function public._sync_sections_meta(p_uid uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    jsonb_object_agg(
      key,
      jsonb_build_object('hash', hash, 'updatedAt', updated_at, 'deviceId', device_id, 'bytes', bytes)
    ),
    '{}'::jsonb)
  from public.sync_sections
  where user_id = p_uid
$$;

create or replace function public._sync_payload(p_uid uuid, p_version integer, p_updated timestamptz, p_have jsonb)
returns jsonb language sql stable security definer set search_path = '' as $$
  with s as (
    select key, value, hash, updated_at, device_id, bytes
    from public.sync_sections where user_id = p_uid
  ),
  changed as (
    select key from s where p_have is null or (p_have ->> key) is distinct from hash
  ),
  gone as (
    select k as key from jsonb_object_keys(coalesce(p_have, '{}'::jsonb)) k
    where not exists (select 1 from s where s.key = k)
  )
  select jsonb_build_object(
    'version',     p_version,
    'updatedAt',   p_updated,
    'sections',    coalesce((select jsonb_object_agg(key, jsonb_build_object('hash', hash, 'updatedAt', updated_at, 'deviceId', device_id, 'bytes', bytes)) from s), '{}'::jsonb),
    'data',        coalesce((select jsonb_object_agg(s.key, s.value) from s join changed c on c.key = s.key), '{}'::jsonb),
    'changedKeys', case when p_have is null then '[]'::jsonb
                        else coalesce((select jsonb_agg(key) from (select key from changed union select key from gone) u), '[]'::jsonb) end,
    'bytes',       coalesce((select sum(bytes) from s), 0),
    'limits',      public._sync_limits()
  )
$$;

create or replace function public._sync_add_revision(p_uid uuid, p_version integer, p_device text, p_keys text[])
returns void language plpgsql security definer set search_path = '' as $$
declare
  c_recent   constant integer := 5;               -- newest individual uploads kept
  c_days     constant integer := 14;              -- daily checkpoints kept (1 per UTC day)
  c_keep_min constant integer := 3;               -- always keep at least 3 newest snapshots
  c_max_rev  constant bigint  := 48 * 1024 * 1024; -- soft byte cap per account
  snap       jsonb;
  snap_bytes integer;
begin
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb)
    into snap from public.sync_sections where user_id = p_uid;
  snap_bytes := octet_length(snap::text);

  insert into public.sync_revisions (user_id, version, device_id, keys, snapshot, bytes)
  values (p_uid, p_version, p_device, coalesce(p_keys, '{}'), snap, snap_bytes)
  on conflict (user_id, version) do nothing;

  delete from public.sync_revisions r
  where r.user_id = p_uid
    and r.version not in (
      (select sr.version
       from public.sync_revisions sr
       where sr.user_id = p_uid
       order by sr.version desc
       limit c_recent)
      union
      (select d.version from (
        select distinct on ((sr.at at time zone 'UTC')::date) sr.version
        from public.sync_revisions sr
        where sr.user_id = p_uid
          and sr.at >= now() - make_interval(days => c_days)
        order by (sr.at at time zone 'UTC')::date desc, sr.version desc
      ) d)
    );

  -- Soft byte cap: prune oldest snapshots beyond 48 MB while keeping at least the newest 3.
  delete from public.sync_revisions r
  where r.user_id = p_uid
    and r.version in (
      select version from (
        select
          sr.version,
          row_number() over (order by sr.version desc) as rn,
          sum(coalesce(sr.bytes, 0)) over (order by sr.version desc rows unbounded preceding) as cum_bytes
        from public.sync_revisions sr
        where sr.user_id = p_uid
      ) ranked
      where rn > c_keep_min and cum_bytes > c_max_rev
    );
end $$;

create or replace function public.sync_push(
  p_base_version integer,
  p_sections     jsonb,
  p_deletions    text[],
  p_device_id    text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid         uuid := auth.uid();
  d           public.sync_docs;
  k           text;
  incoming    jsonb;
  val         jsonb;
  sz          integer;
  h           text;
  existing_h  text;
  existing_sz integer;
  del_sz      integer;
  total       bigint;
  n_sections  integer;
  applied     text[] := '{}';
  rejected    jsonb  := '[]'::jsonb;
  max_section constant integer := 16 * 1024 * 1024;
  max_account constant bigint  := 64 * 1024 * 1024;
  max_count   constant integer := 200;
begin
  if uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  insert into public.sync_docs (user_id) values (uid) on conflict do nothing;
  select * into d from public.sync_docs where user_id = uid for update;   -- serialises concurrent pushes

  if p_base_version is distinct from d.version then
    return jsonb_build_object('conflict', true) || public._sync_payload(uid, d.version, d.updated_at, null);
  end if;

  -- Process deletions first so freed quota & section slots are available to replacements in the same push.
  foreach k in array coalesce(p_deletions, '{}') loop
    if k ~ '^[A-Za-z0-9._:-]{1,80}$' then
      delete from public.sync_sections where user_id = uid and key = k returning bytes into del_sz;
      if found then applied := applied || ('-' || k); end if;
    end if;
  end loop;

  select coalesce(sum(bytes), 0), count(*)
    into total, n_sections from public.sync_sections where user_id = uid;

  for k, incoming in select * from jsonb_each(coalesce(p_sections, '{}'::jsonb)) loop
    if k !~ '^[A-Za-z0-9._:-]{1,80}$' then
      rejected := rejected || jsonb_build_object('key', k, 'reason', 'invalid_key'); continue;
    end if;
    if jsonb_typeof(incoming) <> 'object' or not (incoming ? 'value') then
      rejected := rejected || jsonb_build_object('key', k, 'reason', 'missing_value'); continue;
    end if;
    val := incoming -> 'value';
    sz  := octet_length(val::text);
    if sz > max_section then
      rejected := rejected || jsonb_build_object('key', k, 'reason', 'section_too_large', 'bytes', sz, 'limit', max_section); continue;
    end if;
    h := md5(val::text);
    select hash, bytes into existing_h, existing_sz from public.sync_sections where user_id = uid and key = k;
    if existing_h = h then continue; end if;

    if existing_h is null then
      if n_sections >= max_count then
        rejected := rejected || jsonb_build_object('key', k, 'reason', 'too_many_sections', 'bytes', sz, 'limit', max_count); continue;
      end if;
      if total + sz > max_account then
        rejected := rejected || jsonb_build_object('key', k, 'reason', 'account_quota_exceeded', 'bytes', total + sz, 'limit', max_account); continue;
      end if;
      n_sections := n_sections + 1;
      total := total + sz;
    else
      if (total - coalesce(existing_sz, 0) + sz) > max_account then
        rejected := rejected || jsonb_build_object('key', k, 'reason', 'account_quota_exceeded', 'bytes', total - coalesce(existing_sz, 0) + sz, 'limit', max_account); continue;
      end if;
      total := total - coalesce(existing_sz, 0) + sz;
    end if;

    insert into public.sync_sections (user_id, key, value, hash, bytes, updated_at, device_id)
    values (uid, k, val, h, sz, now(), p_device_id)
    on conflict (user_id, key) do update
      set value = excluded.value, hash = excluded.hash, bytes = excluded.bytes, updated_at = now(), device_id = excluded.device_id;
    applied := applied || k;
  end loop;

  if coalesce(array_length(applied, 1), 0) = 0 then
    return jsonb_build_object('version', d.version, 'updatedAt', d.updated_at,
      'sections', public._sync_sections_meta(uid),
      'applied', '[]'::jsonb, 'rejected', rejected, 'unchanged', true,
      'bytes', total, 'limits', public._sync_limits());
  end if;

  update public.sync_docs set version = version + 1, updated_at = now()
    where user_id = uid returning * into d;
  perform public._sync_add_revision(uid, d.version, p_device_id, array(select regexp_replace(a, '^-', '') from unnest(applied) a));

  return jsonb_build_object('version', d.version, 'updatedAt', d.updated_at,
    'sections', public._sync_sections_meta(uid),
    'applied', to_jsonb(applied), 'rejected', rejected, 'unchanged', false,
    'bytes', total, 'limits', public._sync_limits());
end $$;

create or replace function public.sync_revisions_list()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  return jsonb_build_object(
    'currentVersion', coalesce((select version from public.sync_docs where user_id = uid), 0),
    'revisions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'version', version, 'at', at, 'deviceId', device_id, 'keys', to_jsonb(keys),
        'bytes', bytes) order by version desc)
      from public.sync_revisions where user_id = uid), '[]'::jsonb));
end $$;

create or replace function public.sync_restore(p_version integer, p_device_id text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  snap jsonb;
  d public.sync_docs;
begin
  if uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  select snapshot into snap from public.sync_revisions where user_id = uid and version = p_version;
  if snap is null then raise exception 'revision_not_found' using errcode = 'P0002'; end if;
  insert into public.sync_docs (user_id) values (uid) on conflict do nothing;
  select * into d from public.sync_docs where user_id = uid for update;

  delete from public.sync_sections where user_id = uid;
  insert into public.sync_sections (user_id, key, value, hash, bytes, updated_at, device_id)
    select uid, e.key, e.value, md5(e.value::text), octet_length(e.value::text), now(), p_device_id
    from jsonb_each(snap) e;

  update public.sync_docs set version = version + 1, updated_at = now() where user_id = uid returning * into d;
  perform public._sync_add_revision(uid, d.version, p_device_id, array(select jsonb_object_keys(snap)));
  return jsonb_build_object('restoredFrom', p_version) || public._sync_payload(uid, d.version, d.updated_at, null);
end $$;

revoke all on function public._sync_limits()                                     from public, anon, authenticated;
revoke all on function public._sync_payload(uuid, integer, timestamptz, jsonb)   from public, anon, authenticated;
revoke all on function public._sync_sections_meta(uuid)                          from public, anon, authenticated;
revoke all on function public._sync_add_revision(uuid, integer, text, text[])    from public, anon, authenticated;
grant execute on function public.sync_pull(jsonb)                                to authenticated;
grant execute on function public.sync_push(integer, jsonb, text[], text)         to authenticated;
grant execute on function public.sync_revisions_list()                           to authenticated;
grant execute on function public.sync_restore(integer, text)                     to authenticated;
