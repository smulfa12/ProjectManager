-- =============================================================
--  Project Manager — Migrasi 013: rincian mandays per project + revisi nego
--
--  pm_projects.mandays_detail = { revisions: [ { label, date, md: {dev, sit, uat, doc, live}, total, note, ... } ] }
--  Komponen: Design & Development · SIT · UAT · Documentation · Live.
--  Revisi terakhir = mandays project yang berlaku.
--
--  Jalankan SEKALI di Supabase: SQL Editor → New query → paste → Run. Aman dijalankan ulang.
-- =============================================================

alter table public.pm_projects
  add column if not exists mandays_detail jsonb not null default '{}'::jsonb;

notify pgrst, 'reload schema';
