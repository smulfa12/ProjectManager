-- =============================================================
--  Project Manager — Migrasi 014: PRL tanpa solusi sementara
--
--  pm_projects.temp_solution: '' / 'Ada' = ada solusi sementara (default), 'Tidak' = langsung solusi permanen.
--  Bila 'Tidak': batas SLA sementara kosong, activity SLA sementara & step "Solusi Sementara" tidak dipakai.
--
--  Jalankan SEKALI di Supabase: SQL Editor → New query → paste → Run. Aman dijalankan ulang.
-- =============================================================

alter table public.pm_projects
  add column if not exists temp_solution text;

notify pgrst, 'reload schema';
