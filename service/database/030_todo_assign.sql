-- =============================================================
--  Project Manager — Migrasi 030: To-do bisa di-assign ke rekan (@nama)
--
--  - pm_todos.assignee_id : user yang harus mengerjakan (kosong = pembuatnya sendiri).
--  - pm_todos.seen_at     : kapan penerima sudah melihat to-do (untuk lonceng 🔔).
--  - Baca: pembuat, penerima, ATAU to-do ber-client yang client-nya di-handle user (seperti 026).
--  - Ubah: pembuat bebas mengubah. Penerima hanya bisa mencentang selesai, menunda tanggal,
--    dan menandai sudah dilihat — perubahan kolom lain dari penerima diabaikan (trigger).
--  - Hapus: hanya pembuat.
--
--  Butuh migrasi 026. Jalankan SEKALI di Supabase: SQL Editor → New query → paste → Run. Aman dijalankan ulang.
-- =============================================================

alter table public.pm_todos add column if not exists assignee_id text references public.pm_members(id) on delete set null;
alter table public.pm_todos add column if not exists seen_at timestamptz;
create index if not exists pm_todos_assignee_idx on public.pm_todos (assignee_id, done_at) where assignee_id is not null;

drop policy if exists "baca sendiri / per client" on public.pm_todos;
drop policy if exists "baca sendiri / penerima / per client" on public.pm_todos;
drop policy if exists "ubah sendiri" on public.pm_todos;
drop policy if exists "ubah pembuat / penerima" on public.pm_todos;

create policy "baca sendiri / penerima / per client" on public.pm_todos for select to authenticated
  using (
    member_id = (select public.pm_my_member_id())
    or assignee_id = (select public.pm_my_member_id())
    or (fu_key is null and client_id is not null
        and ((select public.pm_is_admin()) or client_id = any ((select public.pm_my_client_ids())::text[])))
  );
create policy "ubah pembuat / penerima" on public.pm_todos for update to authenticated
  using (member_id = (select public.pm_my_member_id()) or assignee_id = (select public.pm_my_member_id()))
  with check (member_id = (select public.pm_my_member_id()) or assignee_id = (select public.pm_my_member_id()));
-- tambah & hapus: tetap hanya pembuat (policy "tambah sendiri" / "hapus sendiri" dari migrasi 026)

-- penerima (bukan pembuat) hanya boleh mengubah done_at, due_date, seen_at
create or replace function public.pm_guard_todo_assignee() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or old.member_id = public.pm_my_member_id() then
    return new;
  end if;
  new.id := old.id; new.member_id := old.member_id; new.assignee_id := old.assignee_id;
  new.title := old.title; new.project_id := old.project_id; new.client_id := old.client_id;
  new.pinned := old.pinned; new.activity_id := old.activity_id;
  new.fu_key := old.fu_key; new.fu_severity := old.fu_severity; new.snooze_until := old.snooze_until;
  new.created_at := old.created_at;
  return new;
end $$;

drop trigger if exists pm_guard_todo_assignee on public.pm_todos;
create trigger pm_guard_todo_assignee before update on public.pm_todos
  for each row execute function public.pm_guard_todo_assignee();

create or replace function public.pm_schema_version() returns integer
language sql stable as $$ select 30 $$;
grant execute on function public.pm_schema_version() to authenticated;

notify pgrst, 'reload schema';
