/**
 * Cek versi database — migrasi mana yang belum dijalankan di Supabase.
 *
 * Tiap migrasi dicek dari objek yang ditambahkannya (tabel / kolom / fungsi), karena
 * migrasi dijalankan manual lewat SQL Editor. Mulai migrasi 024 ada pm_schema_version().
 */
import * as db from './database.service.js';
import * as store from './store.service.js';

/** Daftar migrasi + cara mengeceknya. */
export const MIGRATIONS = [
  { no: '005', label: 'Kontrak maintenance client', check: { table: 'pm_clients', column: 'maintenance_tcv' } },
  { no: '007', label: 'SLA PRL', check: { table: 'pm_projects', column: 'sla_perm_due' } },
  { no: '008', label: 'PIC Bank', check: { table: 'pm_clients', column: 'pic_list' } },
  { no: '011', label: 'Periode maintenance', check: { table: 'pm_clients', column: 'periods' } },
  { no: '012', label: 'Activity maintenance bank', check: { table: 'pm_activities', column: 'client_id' } },
  { no: '013', label: 'Rincian mandays', check: { table: 'pm_projects', column: 'mandays_detail' } },
  { no: '014', label: 'Solusi sementara PRL', check: { table: 'pm_projects', column: 'temp_solution' } },
  { no: '015', label: 'Biaya tambahan (entertain / overhead)', check: { table: 'pm_projects', column: 'overhead_cost' } },
  { no: '016', label: 'Logo client', check: { table: 'pm_clients', column: 'logo' } },
  { no: '017', label: 'Need Attention', check: { table: 'pm_attention' } },
  { no: '018', label: 'Versioning Object', check: { table: 'pm_objects' } },
  { no: '019', label: 'Percepatan Versioning Object', check: { rpc: 'pm_my_client_ids' } },
  { no: '020', label: 'Gross Profit Free Mandays / Waived = 0', check: { gpZero: true } },
  { no: '021', label: 'Hold timeline project', check: { table: 'pm_projects', column: 'holds' } },
  { no: '022', label: 'Alokasi jam/hari activity', check: { table: 'pm_activities', column: 'alloc_hours' } },
  { no: '023', label: 'Cuti Tim', check: { table: 'pm_leaves' } },
  { no: '024', label: 'Index history + penanda versi', check: { rpc: 'pm_schema_version' } },
  { no: '025', label: 'To-do pribadi (Fokus Saya)', check: { table: 'pm_todos' } },
  { no: '026', label: 'To-do terlihat per client', check: { table: 'pm_todos', column: 'client_id' } },
  { no: '027', label: 'Penilaian KPI antar rekan', check: { table: 'pm_kpi_reviews' } },
  { no: '028', label: 'Pengetatan akses (keamanan)', check: { rpc: 'pm_is_member' } },
  { no: '029', label: 'Batasan per role (keuangan & hapus activity)', check: { rpc: 'pm_can_finance' } },
  { no: '030', label: 'To-do di-assign ke rekan (@nama)', check: { table: 'pm_todos', column: 'assignee_id' } },
];
export const LATEST = Number(MIGRATIONS[MIGRATIONS.length - 1].no);
export const fileOf = (no) => `service/database/${no}_*.sql`;

const isMissingFn = (err) => err && (err.code === 'PGRST202' || /could not find the function|does not exist/i.test(err.message || ''));
const isMissingCol = (err) => err && (['42703', 'PGRST204', '42P01', 'PGRST205'].includes(err.code) || /does not exist|could not find/i.test(err.message || ''));

async function probe(c, check) {
  if (check.rpc) {
    const { error } = await c.rpc(check.rpc);
    if (isMissingFn(error)) return { ok: false };
    if (error) return { ok: null, detail: error.message };
    return { ok: true };
  }
  if (check.gpZero) {
    const { count, error } = await c.from('pm_projects').select('id', { count: 'exact', head: true }).in('cost_type', ['Free Mandays', 'Waived']).neq('gross_profit', 0);
    if (error) return { ok: null, detail: error.message };
    return { ok: !count, detail: count ? `${count} project Free Mandays / Waived masih punya Gross Profit ≠ 0` : '' };
  }
  const { error } = await c.from(check.table).select(check.column || 'id').limit(1);
  if (isMissingCol(error)) return { ok: false };
  if (error) return { ok: null, detail: error.message };
  return { ok: true };
}

/** Cek semua migrasi → [{ no, label, ok: true|false|null, detail }]. */
export async function checkAll() {
  if (store.mode() !== 'cloud') return MIGRATIONS.map((m) => ({ ...m, ok: true, detail: 'Mode lokal' }));
  const c = await db.client();
  return Promise.all(MIGRATIONS.map(async (m) => ({ ...m, ...(await probe(c, m.check).catch((err) => ({ ok: null, detail: err.message }))) })));
}

/** Cek cepat saat login: nomor migrasi yang belum dijalankan (kosong = lengkap). */
export async function pending() {
  if (store.mode() !== 'cloud') return [];
  const c = await db.client();
  const { data, error } = await c.rpc('pm_schema_version');
  if (!error && Number(data) >= LATEST) return [];
  const rows = await checkAll();
  return rows.filter((r) => r.ok === false).map((r) => r.no);
}
