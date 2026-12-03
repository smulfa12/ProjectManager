-- =============================================================
--  Project Manager — Migrasi 015: biaya tambahan di perhitungan Gross Profit
--
--  pm_projects.entertain_cost : biaya Entertain, Gift, Training (di luar scope project), Rp
--  pm_projects.overhead_cost  : biaya Overhead, Rp
--
--  Gross Profit = Revenue − (Mandays × biaya internal/MD) − Entertain/Gift/Training − Overhead
--
--  Jalankan SEKALI di Supabase: SQL Editor → New query → paste → Run. Aman dijalankan ulang.
-- =============================================================

alter table public.pm_projects
  add column if not exists entertain_cost numeric not null default 0,
  add column if not exists overhead_cost  numeric not null default 0;

notify pgrst, 'reload schema';
