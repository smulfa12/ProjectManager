-- =============================================================
--  Project Manager — Migrasi 020: Gross Profit project Free Mandays / Waived = 0
--
--  Project dengan Cost Type "Free Mandays" atau "Waived" tidak dihitung rugi
--  (sebelumnya Gross Profit = 0 - biaya mandays → minus).
--
--  Jalankan SEKALI di Supabase: SQL Editor → New query → paste → Run. Aman dijalankan ulang.
-- =============================================================

update public.pm_projects
set gross_profit = 0, updated_at = now()
where cost_type in ('Free Mandays', 'Waived') and gross_profit <> 0;
