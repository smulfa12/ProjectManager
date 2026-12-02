-- =============================================================
--  Project Manager — Migrasi 012: activity Maintenance per bank (client)
--
--  Activity sekarang bisa dihubungkan ke:
--    - Project                  (project_id terisi)
--    - Maintenance bank/client  (project_id kosong, client_id terisi)
--    - Internal                 (keduanya kosong)
--
--  Hak akses activity maintenance = sesuai client yang di-handle (sama seperti project).
--
--  Jalankan SEKALI di Supabase: SQL Editor → New query → paste → Run. Aman dijalankan ulang.
-- =============================================================

alter table public.pm_activities
  add column if not exists client_id text references public.pm_clients(id) on delete set null;

create index if not exists pm_activities_client_idx on public.pm_activities (client_id);

drop policy if exists "per client" on public.pm_activities;
create policy "per client" on public.pm_activities for all to authenticated
  using (
    case when project_id is not null then public.pm_can_project(project_id)
         when client_id is not null then public.pm_can_client(client_id)
         else public.pm_is_admin() or member_id = public.pm_my_member_id() end
  )
  with check (
    case when project_id is not null then public.pm_can_project(project_id)
         when client_id is not null then public.pm_can_client(client_id)
         else public.pm_is_admin() or member_id = public.pm_my_member_id() end
  );

notify pgrst, 'reload schema';
