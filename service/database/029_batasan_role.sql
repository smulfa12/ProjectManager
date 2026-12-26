-- =============================================================
--  Project Manager — Migrasi 029: Batasan per role
--
--  1) Data keuangan project (Cost/Free Mandays, Mandays, rincian mandays, Price TCV, Revenue,
--     biaya entertain/overhead, Gross Profit) hanya bisa diubah Admin & PM.
--     Perubahan kolom tsb dari member DIABAIKAN (nilai lama dipertahankan) — kolom lain
--     (status, target, catatan, …) tetap tersimpan, jadi update harian member tidak gagal.
--     Project baru dari member: kolom keuangan dikosongkan (Cost/Free Mandays tetap).
--  2) Hapus activity: pemiliknya (yang di-assign), PM, atau Admin.
--     Activity otomatis (id sla-… / sdlc-…) tetap bisa dirapikan oleh sistem.
--  Status, target & membuat project baru: tetap semua member yang meng-handle client.
--
--  Butuh migrasi 028. Jalankan SEKALI di Supabase: SQL Editor → New query → paste → Run. Aman dijalankan ulang.
-- =============================================================

create or replace function public.pm_can_finance() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is null or public.pm_is_admin() or public.pm_is_pm();  -- uid null = SQL Editor / service role
$$;
grant execute on function public.pm_can_finance() to authenticated;

create or replace function public.pm_guard_project_finance() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.pm_can_finance() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.mandays := 0; new.price_tcv := 0; new.revenue := 0;
    new.entertain_cost := 0; new.overhead_cost := 0; new.gross_profit := 0;
    new.mandays_detail := '{}'::jsonb;
  else
    new.cost_type := old.cost_type; new.mandays := old.mandays; new.mandays_detail := old.mandays_detail;
    new.price_tcv := old.price_tcv; new.revenue := old.revenue;
    new.entertain_cost := old.entertain_cost; new.overhead_cost := old.overhead_cost; new.gross_profit := old.gross_profit;
  end if;
  return new;
end $$;

drop trigger if exists pm_guard_project_finance on public.pm_projects;
create trigger pm_guard_project_finance before insert or update on public.pm_projects
  for each row execute function public.pm_guard_project_finance();

-- 2) Activity: baca / tambah / ubah per akses project / client (sama seperti migrasi 012), hapus dibatasi
drop policy if exists "per client" on public.pm_activities;
drop policy if exists "baca per client" on public.pm_activities;
drop policy if exists "tambah per client" on public.pm_activities;
drop policy if exists "ubah per client" on public.pm_activities;
drop policy if exists "hapus pemilik / pm / admin" on public.pm_activities;

create or replace function public.pm_can_activity(pid text, cid text, mid text) returns boolean
language sql stable security definer set search_path = public as $$
  select case when pid is not null then public.pm_can_project(pid)
              when cid is not null then public.pm_can_client(cid)
              else public.pm_is_admin() or mid = public.pm_my_member_id() end
$$;
grant execute on function public.pm_can_activity(text, text, text) to authenticated;

create policy "baca per client" on public.pm_activities for select to authenticated
  using (public.pm_can_activity(project_id, client_id, member_id));
create policy "tambah per client" on public.pm_activities for insert to authenticated
  with check (public.pm_can_activity(project_id, client_id, member_id));
create policy "ubah per client" on public.pm_activities for update to authenticated
  using (public.pm_can_activity(project_id, client_id, member_id))
  with check (public.pm_can_activity(project_id, client_id, member_id));
create policy "hapus pemilik / pm / admin" on public.pm_activities for delete to authenticated
  using (public.pm_can_activity(project_id, client_id, member_id)
         and ((select public.pm_is_admin()) or (select public.pm_is_pm())
              or member_id = (select public.pm_my_member_id())
              or id like 'sla-%' or id like 'sdlc-%'));

create or replace function public.pm_schema_version() returns integer
language sql stable as $$ select 29 $$;
grant execute on function public.pm_schema_version() to authenticated;

notify pgrst, 'reload schema';
