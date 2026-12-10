-- =============================================================
--  Project Manager — Migrasi 022: alokasi jam/hari activity (untuk %workload)
--
--  pm_activities.alloc_hours = perkiraan jam kerja per hari untuk activity
--  (0 = pakai Estimasi jam / default per jenis di Setting).
--
--  Jalankan SEKALI di Supabase: SQL Editor → New query → paste → Run. Aman dijalankan ulang.
-- =============================================================

alter table public.pm_activities
  add column if not exists alloc_hours numeric not null default 0;

notify pgrst, 'reload schema';
