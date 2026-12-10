-- =============================================================
--  Project Manager — Migrasi 021: Hold timeline project
--
--  pm_projects.holds = [ { id, from, to, days, reason, prevStatus, shifted, ... } ]
--  Catatan hold tanpa "to" = project sedang di-hold.
--
--  Jalankan SEKALI di Supabase: SQL Editor → New query → paste → Run. Aman dijalankan ulang.
-- =============================================================

alter table public.pm_projects
  add column if not exists holds jsonb not null default '[]'::jsonb;

notify pgrst, 'reload schema';
