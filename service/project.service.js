/**
 * Project Service — data project, perhitungan biaya (TCV, revenue, gross profit),
 * Uniq ID otomatis, member assignment, dan history update.
 */
import * as store from './store.service.js';
import * as auth from './auth.service.js';
import * as master from './master.service.js';
import * as clients from './client.service.js';
import { today, dateLabel, dateTimeLabel, toISODate, fixYear } from './format.service.js';
import * as sla from './sla.service.js';

/** Label tiap field (dipakai form, tabel, export, & history). */
export const FIELDS = {
  code: 'Uniq ID Project',
  systemId: 'Project ID Sistem',
  title: 'Nama Project',
  type: 'Tipe',
  clientId: 'Client',
  jiraNo: 'No Jira',
  module: 'Modul',
  crNo: 'No CR Client',
  date: 'Date',
  costType: 'Cost/Free Mandays',
  mandays: 'Mandays',
  priceTcv: 'Price TCV',
  revenue: 'Revenue',
  entertainCost: 'Entertain, Gift, Training',
  overheadCost: 'Overhead',
  grossProfit: 'Gross Profit',
  bast: 'BAST',
  bastDate: 'Tanggal BAST',
  picBank: 'PIC Bank',
  picMlpt: 'PIC MLPT',
  startDate: 'Start',
  target: 'Target',
  endDate: 'Selesai Aktual',
  status: 'Status',
  remark: 'Remark',
  notes: 'Notes',
  priority: 'Prioritas',
  reportedAt: 'Waktu Lapor',
  tempDoneAt: 'Solusi Sementara selesai',
  permDoneAt: 'Solusi Permanen selesai',
  tempSolution: 'Solusi Sementara', // PRL: 'Ada' (default) / 'Tidak'
};

const DATETIME = ['reportedAt', 'tempDoneAt', 'permDoneAt'];

const NUMERIC = ['mandays', 'priceTcv', 'revenue', 'entertainCost', 'overheadCost', 'grossProfit'];

/** Project yang boleh dilihat user ini. */
export function list() {
  const allowed = new Set(auth.allowedClientIds());
  return store.filter('projects', (p) => allowed.has(p.clientId)).sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.code.localeCompare(a.code));
}

export const get = (id) => store.get('projects', id);

/** Uniq ID berikutnya: PRJ-YYMM-0001 (nomor urut per bulan). */
export function nextCode(date = today()) {
  const prefix = `${master.finance().codePrefix || 'PRJ'}-${date.slice(2, 4)}${date.slice(5, 7)}-`;
  const max = store
    .filter('projects', (p) => p.code?.startsWith(prefix))
    .reduce((m, p) => Math.max(m, Number(p.code.slice(prefix.length)) || 0), 0);
  return prefix + String(max + 1).padStart(4, '0');
}

/**
 * Hitung otomatis nilai project dari mandays & harga client:
 *  - Price TCV   = mandays × price per mandays client  (hanya tipe Cost; Free Mandays / Waived → 0)
 *  - Revenue     = Price TCV
 *  - Overhead    = Revenue × % overhead (Setting) bila % diisi; selain itu nominal yang diinput
 *  - Gross Profit= Revenue − mandays × biaya internal per mandays (Setting)
 *                  − Entertain/Gift/Training (di luar scope project) − Overhead
 */
export function calculate({ clientId, mandays, costType, entertainCost = 0, overheadCost = 0 }) {
  const client = clients.get(clientId);
  const md = Number(mandays) || 0;
  const rate = Number(client?.pricePerMandays) || 0;
  const cost = md * (Number(master.finance().costPerMandays) || 0);
  const priceTcv = costType === 'Cost' ? md * rate : 0;
  const pct = Number(master.finance().overheadPct) || 0;
  const overhead = pct ? Math.round((priceTcv * pct) / 100) : Number(overheadCost) || 0;
  const entertain = Number(entertainCost) || 0;
  return { priceTcv, revenue: priceTcv, entertainCost: entertain, overheadCost: overhead, grossProfit: costType === 'Cost' ? priceTcv - cost - entertain - overhead : 0 /* Free Mandays / Waived: tidak dihitung rugi */, rate, cost, overheadPct: pct };
}

function clean(input) {
  const out = {};
  Object.keys(FIELDS).forEach((k) => {
    if (!(k in input)) return;
    out[k] = NUMERIC.includes(k) ? Number(input[k]) || 0 : String(input[k] ?? '').trim();
    if (['date', 'startDate', 'target', 'endDate', 'bastDate'].includes(k)) out[k] = fixYear(out[k]);
  });
  if (out.costType && !master.COST_TYPES.includes(out.costType)) out.costType = 'Cost';
  return out;
}

const show = (field, v) => {
  if (field === 'clientId') return clients.nameOf(v);
  if (['date', 'startDate', 'target', 'endDate', 'bastDate'].includes(field) && v) return dateLabel(v);
  if (DATETIME.includes(field) && v) return dateTimeLabel(v);
  return v === '' || v == null ? '-' : String(v);
};

/** Bandingkan nilai lama vs baru → daftar perubahan untuk history. */
function diff(before, after) {
  return Object.keys(FIELDS)
    .filter((k) => k in after && String(before[k] ?? '') !== String(after[k] ?? ''))
    .map((k) => ({ field: k, label: FIELDS[k], from: show(k, before[k]), to: show(k, after[k]) }));
}

async function log(projectId, action, changes, note = '') {
  return store.add('history', { projectId, action, changes, note, byEmail: auth.currentUser()?.email || '' });
}

/**
 * PRL: hitung batas SLA (sementara & permanen) dari prioritas + SLA client.
 * Target kosong (atau sama dengan batas SLA lama) ikut = batas SLA permanen.
 * Bukan PRL: data SLA dikosongkan.
 */
function applySla(data, before) {
  const merged = { ...(before || {}), ...data };
  if (!sla.applies(merged)) {
    Object.assign(data, { priority: '', slaTempDue: '', slaPermDue: '' });
    return;
  }
  if (merged.priority && !merged.reportedAt) data.reportedAt = sla.reportedAt(merged);
  const d = sla.dues({ ...merged, ...data });
  data.slaTempDue = d.temp;
  data.slaPermDue = d.perm;
  const oldDue = before?.slaPermDue ? toISODate(new Date(before.slaPermDue)) : '';
  if (d.perm && (!merged.target || merged.target === oldDue)) data.target = toISODate(new Date(d.perm));
}

/** Hitung ulang SLA semua PRL yang belum selesai di satu client (setelah SLA client diubah). */
export async function recalcSla(clientId) {
  const rows = list().filter((p) => p.clientId === clientId && sla.applies(p) && p.priority && !master.isClosed(p.status));
  let n = 0;
  for (const p of rows) {
    const d = sla.dues(p);
    if (d.temp === p.slaTempDue && d.perm === p.slaPermDue) continue;
    await save(p.id, { ...p }, 'SLA dihitung ulang (setting SLA client berubah)');
    n++;
  }
  return n;
}

/** Kolom keuangan project (hanya Admin / PM yang bisa mengubah). */
export const FINANCE = ['costType', 'mandays', 'mandaysDetail', 'priceTcv', 'revenue', 'entertainCost', 'overheadCost', 'grossProfit'];

export async function save(id, input, note = '') {
  const data = clean(input);
  if (!data.clientId) throw new Error('Client wajib dipilih');
  if (!auth.canClient(data.clientId)) throw new Error('Anda tidak meng-handle client ini');
  if (!data.type) throw new Error('Tipe wajib dipilih');
  // PRL (dan tipe tanpa biaya lain): tidak ada biaya — Cost/FreeMandays, mandays, TCV, revenue, GP & BAST kosong
  if (master.isNoCost(data.type)) Object.assign(data, { costType: '', mandays: 0, priceTcv: 0, revenue: 0, entertainCost: 0, overheadCost: 0, grossProfit: 0, bast: '', bastDate: '' });
  // Free Mandays / Waived: Gross Profit tidak dihitung (tidak minus)
  if (data.costType && data.costType !== 'Cost') data.grossProfit = 0;
  applySla(data, id ? get(id) : null);
  // data keuangan hanya Admin / PM (dijaga juga di database, migrasi 029)
  if (!auth.canFinance()) {
    const before = id ? get(id) : null;
    FINANCE.forEach((k) => (data[k] = before ? before[k] : k === 'costType' ? (master.isNoCost(data.type) ? '' : data.costType || 'Cost') : k === 'mandaysDetail' ? {} : 0));
  }

  if (!id) {
    data.code = data.code || nextCode(data.date || today());
    if (store.find('projects', (p) => p.code === data.code)) throw new Error(`Uniq ID ${data.code} sudah dipakai`);
    data.status = data.status || master.statusNames()[0];
    const row = await store.add('projects', { ...data, members: [], createdBy: auth.currentUser()?.email || '' });
    await log(row.id, 'create', [], note || 'Project dibuat');
    await sla.syncActivities(row);
    return row;
  }

  const before = get(id);
  if (data.code && data.code !== before.code && store.find('projects', (p) => p.code === data.code && p.id !== id)) throw new Error(`Uniq ID ${data.code} sudah dipakai`);
  const changes = diff(before, data);
  if (data.status && master.isClosed(data.status) && !before.endDate && !data.endDate) data.endDate = today();
  const row = await store.update('projects', id, data);
  if (changes.length || note) await log(id, changes.some((c) => c.field === 'status') ? 'status' : 'update', changes, note);
  await sla.syncActivities(row);
  // tiket jadi Live / Closed → object yang pending diterapkan ke Latest Version (Versioning Object)
  if (changes.some((c) => c.field === 'status')) {
    try {
      await (await import('./object.service.js')).applyProject(id);
    } catch (err) {
      console.warn('Gagal menerapkan object ke Latest Version', err);
    }
  }
  return row;
}

/** Ubah total mandays project (dari revisi mandays) + hitung ulang TCV, Revenue & GP. */
export async function setMandays(id, total, note = '') {
  const p = get(id);
  if (!p) throw new Error('Project tidak ditemukan');
  if (master.isNoCost(p.type)) return p;
  const calc = p.costType ? calculate({ ...p, mandays: total }) : {};
  const patch = { ...p, mandays: total };
  if (p.costType) Object.assign(patch, { priceTcv: calc.priceTcv, revenue: calc.revenue, overheadCost: calc.overheadCost, grossProfit: calc.grossProfit });
  return save(id, patch, note);
}

export async function remove(id) {
  // activity & history ikut terhapus (database: on delete cascade)
  store.filter('activities', (a) => a.projectId === id).forEach((a) => store.remove('activities', a.id).catch(() => {}));
  return store.remove('projects', id);
}

/* ---------- Member assignment ---------- */

export async function setMembers(id, members, note = '') {
  const before = get(id);
  const names = (list) => list.map((m) => store.get('members', m.memberId)?.name || '?').join(', ') || '-';
  const row = await store.update('projects', id, { members });
  await log(id, 'member', [{ field: 'members', label: 'Member', from: names(before.members || []), to: names(members) }], note);
  return row;
}

/* ---------- History update (catatan) ---------- */

/** "2026-11-27" → "27/11/26" (format Remark seperti di tracker). */
const shortDate = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}`;

/** Remark project = catatan terbaru, mis. "27/11/26 : Waiting UAT". */
async function syncRemark(projectId) {
  const latest = history(projectId).find((h) => h.action === 'note' && h.note);
  if (!latest) return;
  const remark = `${shortDate(latest.createdAt.slice(0, 10))} : ${latest.note}`;
  if (get(projectId)?.remark !== remark) await store.update('projects', projectId, { remark });
}

/** Tanggal (YYYY-MM-DD) → timestamp jam 09:00 WIB; tanggal hari ini memakai jam sekarang. */
const stamp = (date) => (!date || date === today() ? new Date().toISOString() : new Date(`${date}T09:00:00+07:00`).toISOString());

/** Tambah catatan update. updateRemark = Remark project ikut diganti catatan terbaru. */
export async function addNote(id, note, { date = '', updateRemark = true } = {}) {
  const row = await store.add('history', { projectId: id, action: 'note', changes: [], note, byEmail: auth.currentUser()?.email || '', createdAt: stamp(date) });
  if (updateRemark) await syncRemark(id);
  return row;
}

/** Boleh edit / hapus history: admin, atau user yang menulis catatan itu. */
/** Catat perubahan activity / step (mis. dari Weekly Meeting) di History project. */
export const logActivityChange = (projectId, label, from, to, note = '') =>
  log(projectId, 'update', [{ field: 'activity', label, from, to }], note);

export const canEditHistory = (h) => auth.isAdmin() || (h.byEmail && h.byEmail === auth.currentUser()?.email);

export async function updateHistory(historyId, { note, date }) {
  const h = store.get('history', historyId);
  if (!h) throw new Error('History tidak ditemukan');
  if (!canEditHistory(h)) throw new Error('Hanya admin / penulis catatan yang bisa mengubah');
  if (!String(note || '').trim() && !(h.changes || []).length) throw new Error('Catatan tidak boleh kosong');
  const patch = { note: String(note || '').trim() };
  if (date && date !== h.createdAt.slice(0, 10)) patch.createdAt = new Date(`${date}T09:00:00+07:00`).toISOString();
  await store.update('history', historyId, patch);
  await syncRemark(h.projectId);
}

export async function removeHistory(historyId) {
  const h = store.get('history', historyId);
  if (!h) return;
  if (!canEditHistory(h)) throw new Error('Hanya admin / penulis catatan yang bisa menghapus');
  await store.remove('history', historyId);
  await syncRemark(h.projectId);
}

export const history = (id) => store.filter('history', (h) => h.projectId === id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

/* ---------- Ringkasan ---------- */

export function summary(rows) {
  const sum = (f) => rows.reduce((s, p) => s + (Number(p[f]) || 0), 0);
  return {
    count: rows.length,
    open: rows.filter((p) => !master.isClosed(p.status)).length,
    overdue: rows.filter((p) => !master.isClosed(p.status) && p.target && p.target < today()).length,
    mandays: sum('mandays'),
    priceTcv: sum('priceTcv'),
    revenue: sum('revenue'),
    grossProfit: sum('grossProfit'),
    // mandays per kategori: Cost (berbayar), Free Mandays, Waived
    mandaysByCost: Object.fromEntries(['Cost', 'Free Mandays', 'Waived'].map((k) => [k, rows.filter((p) => p.costType === k).reduce((s, p) => s + (Number(p.mandays) || 0), 0)])),
  };
}

/** Jenis tiket dari No Jira: "BV" (BV-xxxx), "Channel", atau "Lainnya". */
export function ticketKind(p) {
  const j = String(p.jiraNo || '').trim();
  if (/^BV[\s-]?\d/i.test(j)) return 'BV';
  if (/channel/i.test(j)) return 'Channel';
  return 'Lainnya';
}
/**
 * Link tiket Jira (hanya tiket BV-): URL dasar (Pengaturan → Master Data) + No Jira.
 * "BV 5335" / "bv-5335" dirapikan menjadi "BV-5335". Selain BV- (mis. Channel) tidak punya link.
 */
export function jiraUrl(p) {
  if (ticketKind(p) !== 'BV') return '';
  const key = String(p.jiraNo).trim().toUpperCase().replace(/^BV[\s-]?/, 'BV-');
  const base = master.links().jiraUrl || '';
  return base ? base.replace(/\/?$/, '/') + encodeURIComponent(key) : '';
}

export const TICKET_KINDS = [
  { key: 'BV', label: 'Tiket BV-' },
  { key: 'Channel', label: 'Channel' },
  { key: 'Lainnya', label: 'Lainnya' },
];

/** Teks pencarian sederhana di semua field utama. */
export function matches(p, q) {
  if (!q) return true;
  const hay = [p.code, p.systemId, p.title, p.type, p.jiraNo, p.module, p.crNo, p.picBank, p.picMlpt, p.status, p.remark, p.notes, p.outstanding, clients.nameOf(p.clientId)]
    .join(' ')
    .toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .every((w) => hay.includes(w));
}
