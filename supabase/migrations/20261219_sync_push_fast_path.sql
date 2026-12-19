-- v23.2.0 — faster pushes (same API, same results).
--
-- Problem: after every successful push, sync_push called _sync_payload(..., null) — which serialises EVERY
-- section's full JSON (~3.5 MB for an active account, ≈ 590 ms of database time) — and then kept only its
-- `sections` metadata. The metadata alone costs ≈ 1 ms.
--
-- Safe to run more than once. Older app versions keep working: the RPC signatures and return shapes are unchanged.

create or replace function public._sync_sections_meta(p_uid uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    jsonb_object_agg(key, jsonb_build_object('hash', hash, 'updatedAt', updated_at, 'deviceId', device_id)),
    '{}'::jsonb)
  from public.sync_sections
  where user_id = p_uid
$$;

revoke all on function public._sync_sections_meta(uuid) from public, anon, authenticated;

do $$
declare
  def text;
  patched text;
begin
  select pg_get_functiondef(p.oid) into def
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'sync_push';

  if def is null then
    raise exception 'sync_push not found — run supabase/schema.sql first';
  end if;

  patched := replace(def,
    '(public._sync_payload(uid, d.version, d.updated_at, null) -> ''sections'')',
    'public._sync_sections_meta(uid)');

  if patched <> def then
    execute patched;
  end if;
end $$;
