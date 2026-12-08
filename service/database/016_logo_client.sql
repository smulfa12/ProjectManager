-- =============================================================
--  Project Manager — Migrasi 016: logo per client
--
--  pm_clients.logo : gambar logo (data URL PNG, diperkecil otomatis maks 256 px saat upload)
--
--  Jalankan SEKALI di Supabase: SQL Editor → New query → paste → Run. Aman dijalankan ulang.
-- =============================================================

alter table public.pm_clients
  add column if not exists logo text;

notify pgrst, 'reload schema';
