-- =============================================================
--  Project Manager — Migrasi 011: riwayat periode maintenance per client
--   pm_clients.periods = [{ "id", "start", "end", "graceEnd", "freeMandays",
--                           "maintenancePrice", "maintenanceTcv", "note" }]
--   graceEnd = batas akhir pemakaian sisa free mandays periode tsb sebelum hangus.
--   Kolom contract_date / contract_end / free_mandays / maintenance_* tetap berisi periode berjalan.
--
--  Jalankan SEKALI di Supabase: SQL Editor → New query → paste → Run. Aman dijalankan ulang.
-- =============================================================
alter table public.pm_clients add column if not exists periods jsonb not null default '[]';

-- periode awal dari data kontrak yang sudah ada
update public.pm_clients
set periods = jsonb_build_array(jsonb_build_object(
      'id', 'per-' || id || '-1',
      'start', coalesce(contract_date, pm_start, date_trunc('year', now())::date)::text,
      'end', coalesce(contract_end, pm_end, (coalesce(contract_date, pm_start, date_trunc('year', now())::date) + interval '1 year' - interval '1 day')::date)::text,
      'graceEnd', '',
      'freeMandays', free_mandays,
      'maintenancePrice', maintenance_price,
      'maintenanceTcv', maintenance_tcv,
      'note', 'Periode awal'))
where periods = '[]'::jsonb;

notify pgrst, 'reload schema';
