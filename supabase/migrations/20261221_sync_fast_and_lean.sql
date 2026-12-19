-- v23.3.1 — Prevent Postgres 57014 statement_timeout on large pushes (Free-tier Nano CPU).
--
-- Fixes:
--   1. Eliminates duplicate `val::text` serialization inside `sync_push` (computes text once for
--      both `octet_length` and `md5`, cutting CPU work in half).
--   2. Uses cached `sum(bytes)` in `_sync_add_revision` instead of serializing the entire
--      snapshot JSONB back to text (`octet_length(snap::text)`).
--   3. Gives `sync_pull`, `sync_push`, and `sync_restore` a 30 s statement timeout (instead of
--      Supabase's 8 s default for `authenticated`) so even multi-MB uploads on Nano CPUs finish
--      cleanly.
--
-- Safe to run more than once (idempotent). Run AFTER 20261220_sync_scale_and_safety.sql.

create or replace function public._sync_add_revision(p_uid uuid, p_version integer, p_device text, p_keys text[])
returns void
language plpgsql
security definer
set search_path = ''
set statement_timeout = '30s'
as $$
declare
  c_recent   constant integer := 5;
  c_days     constant integer := 14;
  c_keep_min constant integer := 3;
  c_max_rev  constant bigint  := 48 * 1024 * 1024;
  snap       jsonb;
  snap_bytes integer;
begin
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb), coalesce(sum(bytes), 0)::integer
    into snap, snap_bytes
    from public.sync_sections where user_id = p_uid;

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

create or replace function public.sync_pull(p_have jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
set statement_timeout = '30s'
as $$
declare
  uid uuid := auth.uid();
  d   public.sync_docs;
begin
  if uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  insert into public.sync_docs (user_id) values (uid) on conflict do nothing;
  select * into d from public.sync_docs where user_id = uid;
  return public._sync_payload(uid, d.version, d.updated_at, p_have);
end $$;

create or replace function public.sync_push(
  p_base_version integer,
  p_sections     jsonb,
  p_deletions    text[],
  p_device_id    text default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
set statement_timeout = '30s'
as $$
declare
  uid         uuid := auth.uid();
  d           public.sync_docs;
  k           text;
  incoming    jsonb;
  val         jsonb;
  val_txt     text;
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
  select * into d from public.sync_docs where user_id = uid for update;

  if p_base_version is distinct from d.version then
    return jsonb_build_object('conflict', true) || public._sync_payload(uid, d.version, d.updated_at, null);
  end if;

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
    val     := incoming -> 'value';
    val_txt := val::text;
    sz      := octet_length(val_txt);
    if sz > max_section then
      rejected := rejected || jsonb_build_object('key', k, 'reason', 'section_too_large', 'bytes', sz, 'limit', max_section); continue;
    end if;
    h := md5(val_txt);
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

create or replace function public.sync_restore(p_version integer, p_device_id text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
set statement_timeout = '30s'
as $$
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

revoke all on function public._sync_add_revision(uuid, integer, text, text[]) from public, anon, authenticated;
grant execute on function public.sync_pull(jsonb)                             to authenticated;
grant execute on function public.sync_push(integer, jsonb, text[], text)      to authenticated;
grant execute on function public.sync_restore(integer, text)                  to authenticated;
