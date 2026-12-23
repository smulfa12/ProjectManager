/**
 * Backup & Restore — salinan seluruh data aplikasi.
 *
 *  - Backup JSON: semua tabel (termasuk history lama & Versioning Object) + pengaturan.
 *    Bisa dipulihkan lewat Restore.
 *  - Backup Excel: satu sheet per tabel, untuk dibaca / diarsipkan (tidak untuk restore).
 *  - Restore: data di file ditulis ulang (upsert per id). Data yang tidak ada di file TIDAK dihapus.
 */
import * as db from './database.service.js';
import * as store from './store.service.js';
import * as auth from './auth.service.js';
import * as excel from './excel.service.js';
import { APP_VERSION } from './version.service.js';

const LAST_KEY = 'pm.backup.last';
export const FORMAT = 'pm-backup';

const LABEL = {
  members: 'User', clients: 'Client', projects: 'Project', history: 'History Update', activities: 'Activity', attention: 'Need Attention',
  objects: 'Object (Latest)', objectChanges: 'Object (Tiket)', objectRecons: 'Rekon Object', leaves: 'Cuti', todos: 'To-do', kpiReviews: 'Penilaian KPI', kpiResults: 'Hasil KPI', reminderLogs: 'Log Reminder',
};
export const labelOf = (k) => LABEL[k] || k;

/** Ambil semua baris semua tabel (lengkap, bukan hanya yang dimuat saat login). */
async function collect(onProgress) {
  const out = {};
  for (const key of Object.keys(db.TABLES)) {
    onProgress?.(labelOf(key));
    if (store.mode() === 'local') {
      out[key] = store.all(key);
      continue;
    }
    if (db.missingTables.has(db.TABLES[key].table)) {
      out[key] = [];
      continue;
    }
    out[key] = await db.fetchTable(key).catch((err) => {
      if (db.isMissingTable(err)) return [];
      throw err;
    });
  }
  const settings = store.mode() === 'local' ? store.allSettings() : await db.fetchSettings();
  return { tables: out, settings };
}

const stamp = () => new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '').replace(/^(\d{8})(\d{4})$/, '$1-$2');

function save(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

async function markDone(kind, counts) {
  await store.saveSetting(LAST_KEY, { at: new Date().toISOString(), by: auth.currentUser()?.email || '', kind, rows: Object.values(counts).reduce((s, n) => s + n, 0) }).catch(() => {});
}
export const last = () => store.setting(LAST_KEY, null);

/** Unduh backup JSON. Mengembalikan jumlah baris per tabel. */
export async function downloadJson(onProgress) {
  const { tables, settings } = await collect(onProgress);
  const counts = Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, v.length]));
  const file = { format: FORMAT, version: APP_VERSION, createdAt: new Date().toISOString(), by: auth.currentUser()?.email || '', counts, tables, settings };
  save(new Blob([JSON.stringify(file)], { type: 'application/json' }), `Backup-ProjectManager-${stamp()}.json`);
  await markDone('json', counts);
  return counts;
}

/** Unduh backup Excel (satu sheet per tabel). */
export async function downloadExcel(onProgress) {
  const { tables } = await collect(onProgress);
  const wb = await excel.workbook();
  const flat = (v) => (v && typeof v === 'object' ? JSON.stringify(v) : v ?? '');
  Object.entries(tables).forEach(([k, rows]) => {
    if (!rows.length) return;
    const cols = db.TABLES[k].columns;
    excel.addSheet(wb, labelOf(k).slice(0, 31), rows.map((r) => Object.fromEntries(cols.map((c) => [c, flat(r[c])]))));
  });
  excel.download(wb, `Backup-ProjectManager-${stamp()}.xlsx`);
  const counts = Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, v.length]));
  await markDone('excel', counts);
  return counts;
}

/** Baca & validasi file backup JSON. */
export async function readFile(file) {
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    throw new Error('File bukan backup JSON yang valid');
  }
  if (data?.format !== FORMAT || !data.tables) throw new Error('File ini bukan backup Project Manager');
  return data;
}

/** Urutan restore mengikuti relasi (client & user dulu, lalu project, dst.). */
const ORDER = ['members', 'clients', 'projects', 'history', 'activities', 'attention', 'objects', 'objectChanges', 'objectRecons', 'leaves', 'todos', 'kpiReviews', 'kpiResults', 'reminderLogs'];

/** Pulihkan data dari backup (upsert). keys = tabel yang dipulihkan. */
export async function restore(backup, { keys = ORDER, settings = true, onProgress } = {}) {
  if (!auth.isAdmin()) throw new Error('Hanya admin yang bisa memulihkan backup');
  const res = {};
  for (const key of ORDER.filter((k) => keys.includes(k) && db.TABLES[k])) {
    const rows = backup.tables[key] || [];
    if (!rows.length) continue;
    onProgress?.(labelOf(key), rows.length);
    await store.bulkAdd(key, rows);
    res[key] = rows.length;
  }
  if (settings && backup.settings) {
    for (const [k, v] of Object.entries(backup.settings)) {
      if (k === LAST_KEY) continue;
      await store.saveSetting(k, v);
    }
  }
  return res;
}
