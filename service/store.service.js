/**
 * Store Service
 * Cache data di memori untuk semua menu (cepat dibaca, tanpa menunggu jaringan).
 *
 *  - Mode cloud  : data diambil dari Supabase saat login, setiap perubahan langsung
 *                  dikirim ke database, dan perubahan user lain masuk lewat realtime.
 *  - Mode lokal  : (supabase.config.js kosong) data disimpan di localStorage browser.
 *
 * Semua menu memakai API yang sama: all / get / add / update / remove / setting.
 */
import * as db from './database.service.js';

const LOCAL_KEY = 'pm.data';
const KEYS = Object.keys(db.TABLES);

const data = Object.fromEntries(KEYS.map((k) => [k, []]));
let settings = {};
const listeners = new Set();

export const mode = () => (db.isConfigured() ? 'cloud' : 'local');

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

/** Dengarkan setiap perubahan data (lokal maupun dari user lain). */
export function onChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
const emit = (info) => listeners.forEach((fn) => fn(info));

/* ---------- Persistensi lokal ---------- */

function persistLocal() {
  if (mode() !== 'local') return;
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify({ data, settings }));
  } catch (err) {
    console.error('Gagal menyimpan data lokal', err);
  }
}

function loadLocal() {
  try {
    const saved = JSON.parse(localStorage.getItem(LOCAL_KEY));
    if (!saved) return false;
    KEYS.forEach((k) => (data[k] = saved.data?.[k] || []));
    settings = saved.settings || {};
    return true;
  } catch {
    return false;
  }
}

export const hasData = () => KEYS.some((k) => data[k].length);

/* ---------- Muat data ---------- */

/* Tabel "recent" (history, log): saat login hanya N bulan terakhir. */
const partial = new Map(); // key → tanggal mulai data yang sudah dimuat (YYYY-MM-DD)
function sinceFor(key) {
  const r = db.TABLES[key].recent;
  if (!r) return '';
  const d = new Date();
  d.setMonth(d.getMonth() - r.months);
  return d.toISOString().slice(0, 10);
}
/** Tanggal mulai data yang dimuat ('' = lengkap). */
export const loadedSince = (key) => partial.get(key) || '';

const mergeRows = (key, rows) => {
  const ids = new Set(rows.map((r) => r.id));
  data[key] = [...data[key].filter((r) => !ids.has(r.id)), ...rows];
};

/** Muat lengkap tabel "recent" (mis. laporan periode lama). from = tanggal awal yang dibutuhkan ('' = semua). */
const fullLoads = new Map();
export function ensureFull(key, from = '') {
  const since = partial.get(key);
  if (mode() === 'local' || !since || (from && from >= since)) return Promise.resolve();
  if (!fullLoads.has(key)) {
    fullLoads.set(key, db.fetchTable(key).then((rows) => {
      data[key] = rows;
      partial.delete(key);
      emit({ key });
    }).finally(() => fullLoads.delete(key)));
  }
  return fullLoads.get(key);
}

/** Muat baris tabel "recent" untuk satu filter (mis. history satu project), sekali per sesi. */
const whereLoads = new Map();
export function ensureWhere(key, where) {
  if (mode() === 'local' || !partial.has(key)) return Promise.resolve();
  const id = `${key}:${JSON.stringify(where)}`;
  if (!whereLoads.has(id)) {
    whereLoads.set(id, db.fetchTable(key, where).then((rows) => mergeRows(key, rows)).catch((err) => {
      whereLoads.delete(id);
      throw err;
    }));
  }
  return whereLoads.get(id);
}

/** Ambil semua data (dari Supabase atau localStorage). */
export async function loadAll() {
  if (mode() === 'local') {
    loadLocal();
    emit({ all: true });
    return;
  }
  // tabel opsional (migrasi baru belum dijalankan) → kosong, aplikasi tetap jalan
  // tabel "lazy" (data besar) tidak ikut dimuat saat login — lihat ensure()
  const keys = KEYS.filter((k) => !db.TABLES[k].lazy);
  partial.clear();
  const rows = await Promise.all(keys.map((k) => db.fetchTable(k, {}, { since: sinceFor(k) }).catch((err) => {
    if (!db.TABLES[k].optional || !db.isMissingTable(err)) throw err;
    db.missingTables.add(db.TABLES[k].table);
    console.warn(`Tabel ${db.TABLES[k].table} belum ada — jalankan migrasi database terbaru`, err);
    return [];
  })));
  keys.forEach((k, i) => (data[k] = rows[i]));
  keys.forEach((k) => sinceFor(k) && partial.set(k, sinceFor(k)));
  loaded.clear(); // data lazy dimuat ulang saat dibuka lagi
  whereLoads.clear();
  settings = await db.fetchSettings();
  emit({ all: true });
}

/**
 * Muat tabel "lazy" untuk satu client (sekali; dimuat ulang setelah loadAll berikutnya).
 * Mode lokal: data sudah ada di memori.
 */
const loaded = new Map(); // `${key}:${clientId}` → Promise
export function ensure(key, clientId, onProgress) {
  if (mode() === 'local' || !clientId) return Promise.resolve();
  const id = `${key}:${clientId}`;
  if (!loaded.has(id)) {
    const p = db
      .fetchLazy(key, clientId, onProgress)
      .then((rows) => {
        data[key] = [...data[key].filter((r) => r.clientId !== clientId), ...rows];
      })
      .catch((err) => {
        // tabel belum dibuat → dianggap kosong; error lain (jaringan, timeout) → boleh dicoba lagi
        if (!db.TABLES[key].optional || !db.isMissingTable(err)) {
          loaded.delete(id);
          throw err;
        }
        db.missingTables.add(db.TABLES[key].table);
        console.warn(`Tabel ${db.TABLES[key].table} belum ada — jalankan migrasi database terbaru`, err);
      });
    loaded.set(id, p);
  }
  return loaded.get(id);
}
/** Ubah data di memori saja (mis. kolom berat yang baru dimuat), tanpa menyimpan ke database. */
export function patchMemory(key, id, patch) {
  const i = data[key].findIndex((r) => r.id === id);
  if (i >= 0) data[key][i] = { ...data[key][i], ...patch };
}
export const isLoaded = (key, clientId) => mode() === 'local' || loaded.has(`${key}:${clientId}`);

export function clearMemory() {
  loaded.clear();
  whereLoads.clear();
  partial.clear();
  KEYS.forEach((k) => (data[k] = []));
  settings = {};
}

/* ---------- Baca ---------- */

export const all = (key) => data[key].slice();
export const get = (key, id) => data[key].find((r) => r.id === id) || null;
export const filter = (key, fn) => data[key].filter(fn);
export const find = (key, fn) => data[key].find(fn) || null;

export const allSettings = () => ({ ...settings });
export function setting(key, fallback) {
  return key in settings && settings[key] != null ? settings[key] : fallback;
}

/* ---------- Tulis ---------- */

function putLocal(key, row) {
  const i = data[key].findIndex((r) => r.id === row.id);
  if (i < 0) data[key].push(row);
  else data[key][i] = row;
}

/** Simpan ke database; bila gagal, kembalikan cache seperti semula lalu lempar error. */
async function commit(key, undo, remote) {
  persistLocal();
  emit({ key });
  if (mode() === 'local') return;
  try {
    await remote();
  } catch (err) {
    undo();
    persistLocal();
    emit({ key });
    throw friendlyError(err);
  }
}

export async function add(key, obj) {
  const now = new Date().toISOString();
  const row = { id: uid(), createdAt: now, updatedAt: now, ...obj };
  putLocal(key, row);
  await commit(key, () => (data[key] = data[key].filter((r) => r.id !== row.id)), () => db.upsertRow(key, row));
  return row;
}

export async function update(key, id, patch) {
  const before = get(key, id);
  if (!before) throw new Error('Data tidak ditemukan');
  const row = { ...before, ...patch, updatedAt: new Date().toISOString() };
  putLocal(key, row);
  await commit(key, () => putLocal(key, before), () => db.upsertRow(key, row));
  return row;
}

export async function remove(key, id) {
  const before = get(key, id);
  data[key] = data[key].filter((r) => r.id !== id);
  await commit(key, () => before && putLocal(key, before), () => db.deleteRow(key, id));
}

/** Simpan banyak baris sekaligus (dipakai import data contoh). */
export async function bulkAdd(key, rows) {
  // pakai indeks id → posisi supaya cepat untuk ribuan baris (rekon object)
  const pos = new Map(data[key].map((r, i) => [r.id, i]));
  const before = new Map();
  rows.forEach((r) => {
    const i = pos.get(r.id);
    if (i === undefined) {
      pos.set(r.id, data[key].length);
      data[key].push(r);
    } else {
      before.set(r.id, data[key][i]);
      data[key][i] = r;
    }
  });
  const undo = () => {
    const ids = new Set(rows.map((r) => r.id));
    data[key] = data[key].filter((r) => !ids.has(r.id) || before.has(r.id)).map((r) => before.get(r.id) || r);
  };
  await commit(key, undo, () => db.upsertRows(key, rows));
}

/** Hapus banyak baris sekaligus. */
export async function bulkRemove(key, ids) {
  const set = new Set(ids);
  const before = data[key].filter((r) => set.has(r.id));
  data[key] = data[key].filter((r) => !set.has(r.id));
  await commit(key, () => before.forEach((r) => putLocal(key, r)), () => db.deleteRows(key, ids));
}

export async function saveSetting(key, value) {
  const before = settings[key];
  settings[key] = value;
  persistLocal();
  emit({ setting: key });
  if (mode() === 'local') return;
  try {
    await db.setSetting(key, value);
  } catch (err) {
    settings[key] = before;
    emit({ setting: key });
    throw friendlyError(err);
  }
}

/** Hapus semua data lokal (mode lokal saja). */
export function resetLocal() {
  clearMemory();
  localStorage.removeItem(LOCAL_KEY);
  emit({ all: true });
}

/* ---------- Realtime dari user lain ---------- */

/** Terapkan perubahan dari user lain. Mengembalikan false bila diabaikan (pantulan perubahan sendiri / data lama). */
export function applyRemote(evt) {
  if (evt.setting) {
    if (JSON.stringify(settings[evt.setting]) === JSON.stringify(evt.value)) return false;
    if (evt.value === undefined) delete settings[evt.setting];
    else settings[evt.setting] = evt.value;
    emit({ setting: evt.setting, remote: true });
    return true;
  }
  const local = get(evt.key, evt.row.id);
  if (evt.deleted) {
    if (!local) return false;
    data[evt.key] = data[evt.key].filter((r) => r.id !== evt.row.id);
  } else {
    if (local && local.updatedAt === evt.row.updatedAt) return false; // perubahan sendiri
    // pantulan perubahan lama yang datang terlambat (mis. 2 simpan beruntun) → jangan timpa data yang lebih baru
    const t = (v) => Date.parse(v) || 0;
    if (local && t(evt.row.updatedAt) && t(evt.row.updatedAt) < t(local.updatedAt)) return false;
    // realtime bisa tidak mengirim kolom besar yang tidak berubah → gabungkan dengan data lokal
    putLocal(evt.key, local && evt.patch ? { ...local, ...evt.patch } : evt.row);
  }
  // row/before: dipakai notifikasi browser (mis. activity baru ditugaskan ke saya)
  emit({ key: evt.key, remote: true, deleted: Boolean(evt.deleted), row: evt.deleted ? local : get(evt.key, evt.row.id), before: local || null });
  return true;
}

/* ---------- Pesan error ---------- */

function friendlyError(err) {
  const code = String(err?.code || '');
  if (code === '42501' || /row-level security/i.test(err?.message || '')) return new Error('Tidak punya akses untuk data ini (cek Pengaturan → User & Akses)');
  if (['PGRST204', 'PGRST205', '42703', '42P01'].includes(code)) return new Error('Database perlu diperbarui: jalankan file SQL terbaru di service/database/ (Supabase → SQL Editor)');
  if (code === '23505') return new Error('Data dengan kode yang sama sudah ada');
  if (code === '23503') return new Error('Data masih dipakai / terhubung dengan data lain');
  return err instanceof Error ? err : new Error(err?.message || String(err));
}
