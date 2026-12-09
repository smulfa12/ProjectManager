-- =============================================================
--  Project Manager — Migrasi 019: percepat Versioning Object (tabel besar)
--
--  - Index (client_id, id) untuk ambil data per client per halaman
--  - Aturan akses (RLS) tabel object dihitung SEKALI per query, bukan per baris
--    (sebelumnya pm_can_client() dipanggil untuk setiap baris → timeout di puluhan ribu object)
--
--  Jalankan SEKALI di Supabase: SQL Editor → New query → paste → Run. Aman dijalankan ulang.
-- =============================================================

create index if not exists pm_objects_client_id_idx on public.pm_objects (client_id, id);
create index if not exists pm_object_changes_client_id_idx on public.pm_object_changes (client_id, id);
create index if not exists pm_object_recons_client_id_idx on public.pm_object_recons (client_id, id);

-- daftar client yang di-handle user yang login
create or replace function public.pm_my_client_ids() returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct c), '{}'::text[])
  from public.pm_members m, unnest(m.client_ids) as c
  where lower(m.email) = public.pm_my_email() and m.active;
$$;
grant execute on function public.pm_my_client_ids() to authenticated;

do $$
declare t text;
begin
  foreach t in array array['pm_objects', 'pm_object_changes', 'pm_object_recons'] loop
    execute format('drop policy if exists "per client" on public.%I', t);
    execute format('create policy "per client" on public.%I for all to authenticated '
      || 'using ((select public.pm_is_admin()) or client_id = any ((select public.pm_my_client_ids())::text[])) '
      || 'with check ((select public.pm_is_admin()) or client_id = any ((select public.pm_my_client_ids())::text[]))', t);
  end loop;
end $$;

analyze public.pm_objects;
analyze public.pm_object_changes;
analyze public.pm_object_recons;

notify pgrst, 'reload schema';
