-- =============================================================
--  Project Manager — Migrasi 028: Pengetatan akses (hasil review keamanan)
--
--  1) Tidak ada lagi "semua akun = admin" saat belum ada admin aktif.
--     → Migrasi ini DIBATALKAN otomatis bila belum ada user ber-role Admin yang aktif,
--       supaya tidak ada yang terkunci di luar.
--  2) Daftar user, pengaturan & cuti hanya bisa dibaca user yang terdaftar & aktif
--     (akun login yang tidak terdaftar di Pengaturan → User tidak melihat apa pun).
--  3) History update: tambah sesuai akses project (penulis = akun sendiri);
--     ubah / hapus hanya penulisnya atau admin (sama seperti di aplikasi).
--  4) Log reminder: hanya admin atau log milik sendiri.
--  5) Penilaian KPI: yang dinilai harus rekan aktif (bukan admin) yang meng-handle client itu.
--
--  Butuh migrasi 027. Jalankan SEKALI di Supabase: SQL Editor → New query → paste → Run. Aman dijalankan ulang.
-- =============================================================

do $$
begin
  if not exists (select 1 from public.pm_members where role = 'admin' and active) then
    raise exception 'Belum ada user ber-role Admin yang aktif. Tambahkan diri Anda sebagai Admin di Pengaturan → User & Akses (email = akun login), lalu jalankan ulang migrasi ini.';
  end if;
end $$;

-- 1) Admin hanya dari tabel user (tanpa fallback setup awal)
create or replace function public.pm_is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and exists (
    select 1 from public.pm_members where lower(email) = public.pm_my_email() and role = 'admin' and active
  );
$$;

-- user terdaftar & aktif?
create or replace function public.pm_is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select public.pm_my_member_id() is not null;
$$;
grant execute on function public.pm_is_member() to authenticated;

-- 2) Baca hanya untuk user terdaftar
drop policy if exists "baca" on public.pm_members;
create policy "baca" on public.pm_members for select to authenticated using ((select public.pm_is_member()));

drop policy if exists "baca" on public.pm_settings;
create policy "baca" on public.pm_settings for select to authenticated using ((select public.pm_is_member()));

drop policy if exists "baca semua" on public.pm_leaves;
create policy "baca semua" on public.pm_leaves for select to authenticated using ((select public.pm_is_member()));

-- 3) History update
drop policy if exists "per project" on public.pm_project_history;
drop policy if exists "baca per project" on public.pm_project_history;
drop policy if exists "tambah per project" on public.pm_project_history;
drop policy if exists "ubah penulis / admin" on public.pm_project_history;
drop policy if exists "hapus penulis / admin" on public.pm_project_history;
create policy "baca per project" on public.pm_project_history for select to authenticated
  using (public.pm_can_project(project_id));
create policy "tambah per project" on public.pm_project_history for insert to authenticated
  with check (public.pm_can_project(project_id)
              and ((select public.pm_is_admin()) or lower(coalesce(by_email, '')) = (select public.pm_my_email())));
create policy "ubah penulis / admin" on public.pm_project_history for update to authenticated
  using ((select public.pm_is_admin()) or (public.pm_can_project(project_id) and lower(coalesce(by_email, '')) = (select public.pm_my_email())))
  with check ((select public.pm_is_admin()) or (public.pm_can_project(project_id) and lower(coalesce(by_email, '')) = (select public.pm_my_email())));
create policy "hapus penulis / admin" on public.pm_project_history for delete to authenticated
  using ((select public.pm_is_admin()) or (public.pm_can_project(project_id) and lower(coalesce(by_email, '')) = (select public.pm_my_email())));

-- 4) Log reminder
drop policy if exists "tulis" on public.pm_reminder_logs;
create policy "tulis" on public.pm_reminder_logs for insert to authenticated
  with check ((select public.pm_is_admin()) or member_id = (select public.pm_my_member_id()));

-- 5) KPI: yang dinilai harus rekan satu client
create or replace function public.pm_kpi_peer(cid text, mid text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.pm_members where id = mid and active and role <> 'admin' and cid = any(client_ids));
$$;
grant execute on function public.pm_kpi_peer(text, text) to authenticated;

drop policy if exists "tambah penilai" on public.pm_kpi_reviews;
drop policy if exists "ubah penilai" on public.pm_kpi_reviews;
create policy "tambah penilai" on public.pm_kpi_reviews for insert to authenticated
  with check (reviewer_id = (select public.pm_my_member_id()) and public.pm_kpi_is_open(period)
              and client_id = any ((select public.pm_my_client_ids())::text[]) and public.pm_kpi_peer(client_id, reviewee_id));
create policy "ubah penilai" on public.pm_kpi_reviews for update to authenticated
  using (reviewer_id = (select public.pm_my_member_id()) and public.pm_kpi_is_open(period))
  with check (reviewer_id = (select public.pm_my_member_id()) and public.pm_kpi_is_open(period) and public.pm_kpi_peer(client_id, reviewee_id));

create or replace function public.pm_schema_version() returns integer
language sql stable as $$ select 28 $$;
grant execute on function public.pm_schema_version() to authenticated;

notify pgrst, 'reload schema';
