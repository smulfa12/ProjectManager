-- =============================================================
--  Project Manager — Migrasi 026: To-do terlihat per client
--
--  - pm_todos.client_id: client to-do (otomatis dari project, atau dipilih langsung).
--  - Baca: pemilik, ATAU to-do ber-client yang client-nya di-handle user (admin: semua client).
--    To-do tanpa client tetap pribadi. Penanda "Sudah di-FU" (fu_key) selalu pribadi.
--  - Tambah / ubah / hapus: hanya pemiliknya.
--
--  Butuh migrasi 025. Jalankan SEKALI di Supabase: SQL Editor → New query → paste → Run. Aman dijalankan ulang.
-- =============================================================

alter table public.pm_todos add column if not exists client_id text references public.pm_clients(id) on delete set null;
create index if not exists pm_todos_client_idx on public.pm_todos (client_id) where client_id is not null;

-- isi client dari project untuk to-do yang sudah ada
update public.pm_todos t set client_id = p.client_id
from public.pm_projects p
where t.project_id = p.id and t.client_id is null;

drop policy if exists "milik sendiri" on public.pm_todos;
drop policy if exists "baca sendiri / per client" on public.pm_todos;
drop policy if exists "tambah sendiri" on public.pm_todos;
drop policy if exists "ubah sendiri" on public.pm_todos;
drop policy if exists "hapus sendiri" on public.pm_todos;

create policy "baca sendiri / per client" on public.pm_todos for select to authenticated
  using (
    member_id = (select public.pm_my_member_id())
    or (fu_key is null and client_id is not null
        and ((select public.pm_is_admin()) or client_id = any ((select public.pm_my_client_ids())::text[])))
  );
create policy "tambah sendiri" on public.pm_todos for insert to authenticated
  with check (member_id = (select public.pm_my_member_id()));
create policy "ubah sendiri" on public.pm_todos for update to authenticated
  using (member_id = (select public.pm_my_member_id()))
  with check (member_id = (select public.pm_my_member_id()));
create policy "hapus sendiri" on public.pm_todos for delete to authenticated
  using (member_id = (select public.pm_my_member_id()));

create or replace function public.pm_schema_version() returns integer
language sql stable as $$ select 26 $$;
grant execute on function public.pm_schema_version() to authenticated;

notify pgrst, 'reload schema';
