-- =============================================================
--  Project Manager — Migrasi 024: index history/log + penanda versi database
--
--  - Index created_at: login hanya memuat history 12 bulan & log 3 bulan terakhir (lebih cepat).
--  - pm_schema_version(): nomor migrasi terakhir yang dijalankan, dipakai menu
--    Setting → Database untuk memberi tahu migrasi yang belum dijalankan.
--    Migrasi berikutnya cukup mengganti angka di fungsi ini.
--
--  Jalankan SEKALI di Supabase: SQL Editor → New query → paste → Run. Aman dijalankan ulang.
-- =============================================================

create index if not exists pm_project_history_created_idx on public.pm_project_history (created_at);
create index if not exists pm_project_history_project_idx on public.pm_project_history (project_id);
create index if not exists pm_reminder_logs_created_idx on public.pm_reminder_logs (created_at);

create or replace function public.pm_schema_version() returns integer
language sql stable as $$ select 24 $$;
grant execute on function public.pm_schema_version() to authenticated;

notify pgrst, 'reload schema';
