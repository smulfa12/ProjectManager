/**
 * Database Service (Supabase)
 * Satu-satunya file yang berbicara langsung dengan Supabase:
 * login, ambil data, simpan / hapus baris, realtime, dan Edge Function.
 */
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './supabase.config.js';

const SDK_URL = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.112.4/+esm';
const PAGE = 1000;

/**
 * Koleksi lokal → tabel database + kolom (nama JS, camelCase).
 * Urutan: tabel INDUK dulu (dipakai saat import data contoh ke database).
 */
export const TABLES = {
  members: {
    table: 'pm_members',
    columns: ['id', 'name', 'email', 'team', 'position', 'role', 'clientIds', 'dailyHours', 'reminder', 'active', 'kpiMenu', 'createdAt', 'updatedAt'],
  },
  clients: {
    table: 'pm_clients',
    columns: ['id', 'code', 'name', 'freeMandays', 'contractDate', 'contractEnd', 'maintenancePrice', 'maintenanceTcv', 'sla', 'picList', 'periods', 'pmStart', 'pmEnd', 'pmFrequency', 'pricePerMandays', 'pic', 'notes', 'logo', 'active', 'createdAt', 'updatedAt'],
  },
  projects: {
    table: 'pm_projects',
    columns: [
      'id', 'code', 'systemId', 'title', 'type', 'clientId', 'jiraNo', 'module', 'crNo', 'outstanding', 'date',
      'costType', 'mandays', 'priceTcv', 'revenue', 'entertainCost', 'overheadCost', 'grossProfit', 'bast', 'bastDate', 'picBank', 'picMlpt',
      'startDate', 'target', 'endDate', 'status', 'remark', 'notes', 'members', 'createdBy',
      'priority', 'reportedAt', 'slaTempDue', 'slaPermDue', 'tempDoneAt', 'permDoneAt', 'tempSolution', 'mandaysDetail', 'holds', 'createdAt', 'updatedAt',
    ],
  },
  history: {
    table: 'pm_project_history',
    // data terus bertambah: saat login hanya N bulan terakhir; sisanya diambil saat dibutuhkan (store.ensureFull / ensureWhere)
    recent: { column: 'createdAt', months: 12 },
    columns: ['id', 'projectId', 'action', 'changes', 'note', 'byEmail', 'createdAt', 'updatedAt'],
  },
  activities: {
    table: 'pm_activities',
    columns: ['id', 'projectId', 'clientId', 'memberId', 'title', 'description', 'planStart', 'planEnd', 'actualStart', 'actualEnd', 'planHours', 'allocHours', 'progress', 'status', 'priority', 'createdAt', 'updatedAt'],
  },
  attention: {
    table: 'pm_attention',
    optional: true, // tabel baru (migrasi 017): bila belum dibuat, aplikasi tetap jalan
    columns: ['id', 'clientId', 'projectId', 'title', 'detail', 'action', 'priority', 'status', 'pic', 'dueDate', 'doneAt', 'createdBy', 'createdAt', 'updatedAt'],
  },
  objects: {
    table: 'pm_objects',
    optional: true, // migrasi 018
    lazy: true, // data besar: dimuat per client saat menu Versioning Object / tab Object dibuka
    columns: ['id', 'clientId', 'library', 'name', 'type', 'attribute', 'description', 'createdDate', 'createdTime', 'sourceDate', 'sourceTime', 'createdBy', 'projectId', 'origin', 'reconAt', 'createdAt', 'updatedAt'],
  },
  objectChanges: {
    table: 'pm_object_changes',
    optional: true, // migrasi 018
    lazy: true, // data besar: dimuat per client saat menu Versioning Object / tab Object dibuka
    columns: ['id', 'clientId', 'projectId', 'library', 'name', 'type', 'description', 'createdDate', 'createdTime', 'sourceDate', 'sourceTime', 'prevSourceDate', 'prevSourceTime', 'changeType', 'appliedAt', 'byEmail', 'createdAt', 'updatedAt'],
  },
  objectRecons: {
    table: 'pm_object_recons',
    optional: true, // migrasi 018
    heavy: ['details'], // tidak ikut diambil di daftar; dimuat saat rekon dibuka (fetchField)
    lazy: true, // data besar: dimuat per client saat menu Versioning Object / tab Object dibuka
    columns: ['id', 'clientId', 'period', 'fileName', 'summary', 'details', 'appliedAt', 'byEmail', 'createdAt', 'updatedAt'],
  },
  leaves: {
    table: 'pm_leaves',
    optional: true, // migrasi 023
    columns: ['id', 'memberId', 'fromDate', 'toDate', 'type', 'halfDay', 'backupId', 'note', 'byEmail', 'createdAt', 'updatedAt'],
  },
  todos: {
    table: 'pm_todos',
    optional: true, // migrasi 025/026/030 — RLS: pembuat, penerima (@nama) + to-do ber-client yang client-nya di-handle
    columns: ['id', 'memberId', 'assigneeId', 'title', 'dueDate', 'projectId', 'clientId', 'doneAt', 'seenAt', 'pinned', 'activityId', 'fuKey', 'fuSeverity', 'snoozeUntil', 'createdAt', 'updatedAt'],
  },
  kpiReviews: {
    table: 'pm_kpi_reviews',
    optional: true, // migrasi 027 — RLS: penilai sendiri + admin
    columns: ['id', 'period', 'clientId', 'reviewerId', 'revieweeId', 'scores', 'note', 'createdAt', 'updatedAt'],
  },
  kpiResults: {
    table: 'pm_kpi_results',
    optional: true, // migrasi 027 — RLS: yang dinilai + admin (tanpa nama penilai)
    columns: ['id', 'period', 'clientId', 'memberId', 'score', 'scores', 'reviewers', 'createdAt', 'updatedAt'],
  },
  reminderLogs: {
    table: 'pm_reminder_logs',
    recent: { column: 'createdAt', months: 3 },
    columns: ['id', 'memberId', 'email', 'subject', 'status', 'detail', 'source', 'createdAt', 'updatedAt'],
  },
};

export const isConfigured = () => Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

/* ---------- Konversi baris ---------- */

const snake = (s) => s.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase());

/** Nilai pengganti NULL untuk kolom non-teks. */
const EMPTY = { clientIds: [], members: [], changes: [], reminder: true, active: true, mandays: 0, priceTcv: 0, revenue: 0, entertainCost: 0, overheadCost: 0, grossProfit: 0, freeMandays: 0, pricePerMandays: 0, maintenancePrice: 0, maintenanceTcv: 0, sla: {}, picList: [], periods: [], mandaysDetail: {}, holds: [], summary: {}, details: [], progress: 0, planHours: 0, allocHours: 0, dailyHours: 8, kpiMenu: false, scores: {}, reviewers: 0 };

/**
 * Buang karakter NUL (\u0000) & kontrol lain — PostgreSQL menolaknya ("unsupported Unicode escape
 * sequence"). Sering terbawa dari Excel / export sistem lain (mis. deskripsi object).
 */
const CTRL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;
export function cleanValue(v) {
  if (typeof v === 'string') return v.replace(CTRL_RE, '');
  if (Array.isArray(v)) return v.map(cleanValue);
  if (v && typeof v === 'object' && !(v instanceof Date)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, cleanValue(x)]));
  return v;
}

/** Kolom opsional (migrasi baru) yang belum ada di database → tidak dikirim. */
const OPTIONAL_COLUMNS = { projects: ['holds'], activities: ['allocHours'], todos: ['clientId', 'assigneeId', 'seenAt'], members: ['kpiMenu'] };
export const missingColumns = new Set();

export function toRow(key, obj) {
  const out = {};
  const skip = obj._lite ? TABLES[key].heavy || [] : []; // kolom berat yang belum dimuat → jangan ditimpa
  TABLES[key].columns.forEach((c) => {
    if (c in obj && !skip.includes(c) && !missingColumns.has(`${key}.${c}`)) out[snake(c)] = obj[c] === '' ? null : cleanValue(obj[c]);
  });
  return out;
}

export function fromRow(key, row, { partial = false } = {}) {
  const out = {};
  TABLES[key].columns.forEach((c) => {
    // partial (realtime): kolom yang tidak dikirim (mis. jsonb besar yang tidak berubah) dilewati
    if (partial && !(snake(c) in row)) return;
    const v = row[snake(c)];
    out[c] = v == null ? (c in EMPTY ? EMPTY[c] : '') : v;
  });
  return out;
}

const tableToKey = Object.fromEntries(Object.entries(TABLES).map(([k, v]) => [v.table, k]));

/* ---------- Client ---------- */

let clientPromise = null;
export function client() {
  if (!isConfigured()) return Promise.reject(new Error('Supabase belum dikonfigurasi'));
  if (!clientPromise) {
    clientPromise = import(SDK_URL)
      .then(({ createClient }) =>
        createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
          auth: { persistSession: true, autoRefreshToken: true, storageKey: 'pm-auth' },
        })
      )
      .catch((err) => {
        clientPromise = null;
        throw err;
      });
  }
  return clientPromise;
}

const must = ({ data, error }) => {
  if (error) throw error;
  return data;
};

/* ---------- Auth ---------- */

export async function getSession() {
  const c = await client();
  return must(await c.auth.getSession()).session;
}

export async function signIn(email, password) {
  const c = await client();
  return must(await c.auth.signInWithPassword({ email, password })).session;
}

/** Kirim email link reset password (Supabase Auth → SMTP). */
export async function sendPasswordReset(email, redirectTo) {
  const c = await client();
  must(await c.auth.resetPasswordForEmail(email, { redirectTo }));
}

/** Ganti password user yang sedang login (termasuk sesi dari link reset). */
export async function updatePassword(password) {
  const c = await client();
  must(await c.auth.updateUser({ password }));
}

export async function signOut() {
  const c = await client();
  await c.auth.signOut();
}

export async function onAuthChange(callback) {
  const c = await client();
  c.auth.onAuthStateChange((event, session) => callback(event, session));
}

export async function isAdminRemote() {
  const c = await client();
  return must(await c.rpc('pm_is_admin')) === true;
}

/* ---------- Baca ---------- */

/**
 * Ambil baris tabel besar per client dengan keyset (id > terakhir) — cepat dengan index (client_id, id).
 * Kolom "heavy" tidak diambil (baris ditandai _lite). onProgress(jumlah) dipanggil tiap halaman.
 */
export async function fetchLazy(key, clientId, onProgress) {
  const c = await client();
  const t = TABLES[key];
  const cols = t.heavy ? t.columns.filter((x) => !t.heavy.includes(x)).map(snake).join(',') : '*';
  const rows = [];
  let last = '';
  for (;;) {
    let q = c.from(t.table).select(cols).eq('client_id', clientId).order('id').limit(PAGE);
    if (last) q = q.gt('id', last);
    const data = must(await q);
    rows.push(...data);
    onProgress?.(rows.length);
    if (data.length < PAGE) break;
    last = data[data.length - 1].id;
  }
  return rows.map((r) => (t.heavy ? { ...fromRow(key, r), _lite: true } : fromRow(key, r)));
}

/** Ambil satu kolom satu baris (mis. detail rekon). */
export async function fetchField(key, id, field) {
  const c = await client();
  const data = must(await c.from(TABLES[key].table).select(snake(field)).eq('id', id).maybeSingle());
  return data ? fromRow(key, data)[field] : undefined;
}

/**
 * Ambil semua baris tabel (opsional filter kolom = nilai, mis. { clientId }).
 * Halaman pertama sekaligus menghitung jumlah baris; halaman berikutnya diambil paralel.
 */
export async function fetchTable(key, where = {}, { since = '' } = {}) {
  const c = await client();
  const query = (opts) => {
    let q = c.from(TABLES[key].table).select('*', opts);
    Object.entries(where).forEach(([k, v]) => (q = q.eq(snake(k), v)));
    if (since && TABLES[key].recent) q = q.gte(snake(TABLES[key].recent.column), since);
    return q.order('id');
  };
  // tanpa count (count exact + RLS bisa kena timeout di tabel besar): ambil 4 halaman paralel
  // per putaran sampai ada halaman yang tidak penuh
  const rows = [...must(await query().range(0, PAGE - 1))];
  let full = rows.length === PAGE;
  for (let from = PAGE; full; from += PAGE * 4) {
    const pages = await Promise.all([0, 1, 2, 3].map(async (k) => must(await query().range(from + k * PAGE, from + (k + 1) * PAGE - 1))));
    pages.forEach((d) => rows.push(...d));
    full = pages.every((d) => d.length === PAGE);
  }
  return rows.map((r) => fromRow(key, r));
}

export async function fetchSettings() {
  const c = await client();
  const data = must(await c.from('pm_settings').select('key, value'));
  return Object.fromEntries(data.map((r) => [r.key, r.value]));
}

/* ---------- Tulis ---------- */

export async function upsertRows(key, rows) {
  const c = await client();
  const parts = [];
  for (let i = 0; i < rows.length; i += 500) parts.push(rows.slice(i, i + 500));
  // beberapa batch paralel (ribuan baris, mis. rekon object)
  for (let i = 0; i < parts.length; i += 4)
    await Promise.all(parts.slice(i, i + 4).map((part) => upsertPart(c, key, part)));
}

/** Upsert satu batch; bila kolom opsional belum ada (migrasi belum dijalankan) → ulangi tanpa kolom itu. */
async function upsertPart(c, key, part) {
  for (;;) {
    const res = await c.from(TABLES[key].table).upsert(part.map((r) => toRow(key, r)));
    const col = res.error && /'(\w+)' column/.exec(res.error.message || '')?.[1];
    const camel = col && (OPTIONAL_COLUMNS[key] || []).find((x) => snake(x) === col);
    if (camel && !missingColumns.has(`${key}.${camel}`)) {
      missingColumns.add(`${key}.${camel}`);
      continue;
    }
    return must(res);
  }
}

export const upsertRow = (key, row) => upsertRows(key, [row]);

export async function deleteRow(key, id) {
  const c = await client();
  must(await c.from(TABLES[key].table).delete().eq('id', id));
}

export async function deleteRows(key, ids) {
  const c = await client();
  for (let i = 0; i < ids.length; i += 200) must(await c.from(TABLES[key].table).delete().in('id', ids.slice(i, i + 200)));
}

export async function setSetting(key, value) {
  const c = await client();
  must(await c.from('pm_settings').upsert({ key, value, updated_at: new Date().toISOString() }));
}

/* ---------- Edge Function ---------- */

export async function invokeFunction(name, body) {
  const c = await client();
  const { data, error } = await c.functions.invoke(name, { body });
  if (error) {
    const status = error.context?.status;
    let detail = '';
    try {
      detail = (await error.context?.json())?.error || '';
    } catch { /* abaikan */ }
    // pesan yang menjelaskan penyebab & langkah perbaikan
    if (error.name === 'FunctionsFetchError' || status === 404)
      throw new Error(`Edge Function "${name}" belum di-deploy di Supabase (atau tidak bisa dihubungi). Deploy dulu: Supabase → Edge Functions → Deploy new function → "${name}" (lihat README bagian Reminder email).`);
    if (status === 401 || status === 403) throw new Error(detail || 'Tidak diizinkan: hanya admin yang bisa mengirim reminder.');
    if (/RESEND_API_KEY|BREVO_API_KEY/.test(detail)) throw new Error('Penyedia email belum diatur: isi secret BREVO_API_KEY (gratis) atau RESEND_API_KEY di Supabase → Edge Functions → Secrets.');
    throw new Error(detail || error.message);
  }
  return data;
}

/* ---------- Realtime ---------- */

/** Tabel opsional yang belum ada di database (diisi store saat muat data). */
export const missingTables = new Set();
/** Error karena tabel belum dibuat (migrasi belum dijalankan)? */
export const isMissingTable = (err) => ['42P01', 'PGRST205', 'PGRST204'].includes(err?.code) || /does not exist|could not find the table|schema cache/i.test(err?.message || '');

/** handler({ key, deleted, row }) untuk tabel, atau ({ setting, value }) untuk pengaturan. */
export async function subscribe(handler) {
  const c = await client();
  let channel = c.channel('pm-sync');
  Object.values(TABLES).forEach(({ table, lazy }) => {
    if (lazy) return; // data besar (Versioning Object): tidak realtime, dimuat ulang saat menu dibuka
    if (missingTables.has(table)) return; // tabel opsional yang belum dibuat
    channel = channel.on('postgres_changes', { event: '*', schema: 'public', table }, (p) => {
      const key = tableToKey[table];
      if (p.eventType === 'DELETE') handler({ key, deleted: true, row: { id: p.old.id } });
      else handler({ key, deleted: false, row: fromRow(key, p.new), patch: fromRow(key, p.new, { partial: true }) });
    });
  });
  channel = channel.on('postgres_changes', { event: '*', schema: 'public', table: 'pm_settings' }, (p) => {
    if (p.eventType === 'DELETE') handler({ setting: p.old.key, value: undefined });
    else handler({ setting: p.new.key, value: p.new.value });
  });
  channel.subscribe();
  return () => c.removeChannel(channel);
}
