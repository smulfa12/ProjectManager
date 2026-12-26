/**
 * Activity Service — activity member dengan timeline target (rencana)
 * dan timeline realtime (aktual), dipakai Gantt chart, Kanban, dashboard & reminder.
 */
import * as store from './store.service.js';
import * as auth from './auth.service.js';
import * as master from './master.service.js';
import * as sdlc from './sdlc.service.js';
import { today, workDays, fixYear, validYear, dateLabel } from './format.service.js';

/* ---------- Lingkup activity: Project · Maintenance bank (client) · Internal ---------- */

/** Awalan nilai pilihan "Maintenance <bank>" di dropdown (mnt:<clientId>). */
export const MNT = 'mnt:';

/** Activity maintenance: tanpa project, terhubung ke client (bank). */
export const isMaintenance = (a) => !a.projectId && Boolean(a.clientId);

/** Client activity: dari project-nya, atau client maintenance. */
export const clientOf = (a) => (a.projectId ? store.get('projects', a.projectId)?.clientId || '' : a.clientId || '');

/** Kunci lingkup untuk dropdown / filter / pengelompokan: id project, mnt:<clientId>, atau '' (internal). */
export const scopeKey = (a) => a.projectId || (a.clientId ? MNT + a.clientId : '');

/** Label singkat lingkup: kode project, "Maintenance BNU", atau "Internal". */
export function scopeCode(a) {
  if (a.projectId) return store.get('projects', a.projectId)?.code || '-';
  if (a.clientId) return `Maintenance ${store.get('clients', a.clientId)?.code || ''}`.trim();
  return 'Internal';
}

/** Label panjang lingkup: "KODE Judul", "🛠 Maintenance BNU — Nama Bank", atau "Internal / tanpa project". */
export function scopeLabel(a) {
  if (a.projectId) {
    const p = store.get('projects', a.projectId);
    return p ? `${p.code}${p.title ? ' ' + p.title : ''}` : '-';
  }
  if (a.clientId) {
    const c = store.get('clients', a.clientId);
    return `🛠 Maintenance ${c?.code || ''}${c?.name && c.name !== c.code ? ' — ' + c.name : ''}`;
  }
  return 'Internal / tanpa project';
}

/** Activity yang boleh dilihat: project/client-nya boleh diakses, atau activity internal. */
export function list() {
  const allowed = new Set(auth.allowedClientIds());
  const me = auth.currentMember();
  return store
    .filter('activities', (a) => {
      // activity maintenance bank: sesuai client yang di-handle
      if (isMaintenance(a)) return allowed.has(a.clientId);
      // activity internal (tanpa project): hanya admin & pemiliknya
      if (!a.projectId) return auth.isAdmin() || (me && a.memberId === me.id);
      const p = store.get('projects', a.projectId);
      return p && allowed.has(p.clientId);
    })
    .sort((a, b) => (a.planStart || '9').localeCompare(b.planStart || '9'));
}

export const get = (id) => store.get('activities', id);
export const ofProject = (projectId) => list().filter((a) => a.projectId === projectId);

// backlog belum masuk antrian kerja → tidak dihitung terlambat / target hari ini
/** Project sedang di-hold (ada catatan hold yang belum dilanjutkan). */
export const isHeld = (p) => Array.isArray(p?.holds) && p.holds.some((h) => h && !h.to);
/** Activity milik project yang sedang di-hold → tidak dihitung beban & tidak dianggap terlambat. */
export const onHold = (a) => Boolean(a?.projectId) && isHeld(store.get('projects', a.projectId));

/** Activity non-SDLC yang sifatnya menunggu pihak lain (UAT, BAST, Waiting/Approval). */
export const WAIT_RE = /\b(uat|bast|waiting|wait|menunggu|approval)\b/i;
export const isWaiting = (a) => WAIT_RE.test(a?.title || '');
/**
 * Masuk %workload? Step SDLC: sesuai pengaturan step (default Requirement Gathering, Development, SIT).
 * Activity lain (manual, maintenance, internal, SLA PRL): dihitung, kecuali judulnya UAT/BAST/Waiting/Approval.
 */
export const countsWorkload = (a) => (sdlc.isStepActivity(a) ? sdlc.stepCountsWorkload(a) : !isWaiting(a));

const isOverdueRaw = (a, t) => master.isActiveWork(a) && a.planEnd && a.planEnd < t && !onHold(a);
export const isOverdue = (a) => isOverdueRaw(a, today());

/** Activity yang menjadi target pada tanggal tertentu (rencana berjalan & belum selesai). */
export const isTargetOn = (a, date) => master.isActiveWork(a) && a.planStart && a.planEnd && a.planStart <= date && a.planEnd >= date;

/** Terlambat/lebih cepat dari rencana (hari). Positif = terlambat. */
export function slip(a) {
  if (!a.planEnd) return 0;
  const end = a.actualEnd || (a.status === 'done' ? a.planEnd : today());
  if (!a.actualEnd && end <= a.planEnd) return 0;
  return workDays(a.planEnd, end) - 1;
}

function clean(input) {
  const progress = Math.max(0, Math.min(100, Number(input.progress) || 0));
  // pilihan "Maintenance <bank>" dikirim sebagai mnt:<clientId>
  const scope = String(input.projectId || '');
  const mnt = scope.startsWith(MNT);
  return {
    projectId: mnt ? '' : scope,
    clientId: mnt ? scope.slice(MNT.length) : scope ? '' : input.clientId || '',
    memberId: input.memberId || '',
    title: String(input.title || '').trim(),
    description: String(input.description || '').trim(),
    planStart: fixYear(input.planStart),
    planEnd: fixYear(input.planEnd),
    actualStart: fixYear(input.actualStart),
    actualEnd: fixYear(input.actualEnd),
    planHours: Number(input.planHours) || 0,
    allocHours: Math.max(0, Number(input.allocHours) || 0),
    progress,
    status: ['backlog', 'todo', 'progress', 'review', 'done'].includes(input.status) ? input.status : 'backlog',
    priority: ['low', 'medium', 'high'].includes(input.priority) ? input.priority : 'medium',
  };
}

/** Lengkapi tanggal aktual sesuai status (realtime). */
function autoActual(data, before = {}) {
  const t = today();
  if (!['todo', 'backlog'].includes(data.status) && !data.actualStart) data.actualStart = before.actualStart || t;
  if (data.status === 'done') {
    data.progress = 100;
    if (!data.actualEnd) data.actualEnd = before.actualEnd || t;
  } else if (before.status === 'done' && data.actualEnd === before.actualEnd) {
    data.actualEnd = '';
  }
  return data;
}

export async function save(id, input) {
  const data = clean(input);
  if (!data.title) throw new Error('Judul activity wajib diisi');
  if (data.planStart && data.planEnd && data.planEnd < data.planStart) throw new Error(`Target selesai (${dateLabel(data.planEnd)}) tidak boleh sebelum tanggal mulai (${dateLabel(data.planStart)})`);
  const badYear = ['planStart', 'planEnd', 'actualStart', 'actualEnd'].find((k) => !validYear(data[k]));
  if (badYear) throw new Error(`Tahun tanggal tidak valid (${data[badYear]}) — cek kembali tanggalnya`);
  if (data.actualStart && data.actualEnd && data.actualEnd < data.actualStart) throw new Error(`Selesai aktual (${dateLabel(data.actualEnd)}) tidak boleh sebelum mulai aktual (${dateLabel(data.actualStart)})`);
  const before = id ? get(id) : {};
  autoActual(data, before);
  const row = id ? await store.update('activities', id, data) : await store.add('activities', data);
  if (row.status === 'done' && before.status !== 'done') await sdlc.promoteNext(row.projectId);
  return row;
}

/** Pindah kolom kanban. */
export async function move(id, status) {
  const a = get(id);
  if (!a || a.status === status) return a;
  const data = autoActual({ ...a, status, progress: status === 'done' ? 100 : ['todo', 'backlog'].includes(status) ? a.progress : Math.max(a.progress, 10) }, a);
  const row = await store.update('activities', id, data);
  if (status === 'done') await sdlc.promoteNext(row.projectId);
  return row;
}

/** Boleh menghapus activity? Pemiliknya (yang di-assign), PM, atau Admin. (database: migrasi 029) */
export function canDelete(a) {
  if (!a) return false;
  if (auth.isAdmin() || auth.currentMember()?.role === 'pm') return true;
  return Boolean(auth.currentMember() && a.memberId === auth.currentMember().id);
}

export async function remove(id) {
  if (!canDelete(store.get('activities', id))) throw new Error('Activity hanya bisa dihapus oleh yang di-assign, PM, atau Admin');
  return store.remove('activities', id);
}

/** Jenis activity untuk alokasi default workload. */
export function workloadKind(a) {
  if (String(a.id || '').startsWith('sla-')) return 'sla';
  if (sdlc.isStepActivity(a)) return 'step';
  if (a.projectId) return 'project';
  return a.clientId ? 'maintenance' : 'internal';
}

/** Estimasi jam diisi manual? (nilai = hari kerja × 8 adalah isian otomatis versi lama → dianggap kosong) */
const manualPlanHours = (a, total) => Number(a.planHours) > 0 && Math.round(Number(a.planHours)) !== total * 8;

/**
 * Hitungan workload satu activity dalam rentang: jam/hari, jam di rentang, dihitung atau tidak & alasannya.
 * Urutan: Alokasi (jam/hari) → Estimasi jam manual (dibagi rata ke hari kerja) → default per jenis (Setting).
 */
export function workloadOf(a, { from, to }) {
  const total = workDays(a.planStart, a.planEnd) || 1;
  const overlap = workDays(a.planStart > from ? a.planStart : from, a.planEnd < to ? a.planEnd : to);
  const kind = workloadKind(a);
  let perDay;
  let source;
  if (Number(a.allocHours) > 0) {
    perDay = Number(a.allocHours);
    source = 'Alokasi';
  } else if (manualPlanHours(a, total)) {
    perDay = Number(a.planHours) / total;
    source = `Estimasi ${Number(a.planHours)} jam`;
  } else {
    perDay = Number(master.workloadDefaults()[kind]) || 0;
    source = 'Default';
  }
  let reason = '';
  if (onHold(a)) reason = 'Project sedang hold';
  else if (kind === 'step' && !sdlc.stepCountsWorkload(a)) reason = `Step "${sdlc.stepName(a)}" tidak masuk workload (Pengaturan → Tahapan SDLC)`;
  else if (kind !== 'step' && isWaiting(a)) reason = 'Judul UAT / BAST / Waiting / Approval';
  return { activity: a, kind, perDay, source, overlap, hours: reason ? 0 : perDay * overlap, counted: !reason, reason };
}

/** Ringkasan beban per member untuk rentang tanggal (items = rincian per activity). */
export function memberLoad(memberId, { from, to }) {
  const rows = list().filter((a) => a.memberId === memberId);
  const inRange = rows.filter((a) => a.status !== 'done' && a.planStart && a.planEnd && a.planStart <= to && a.planEnd >= from);
  const items = inRange.map((a) => workloadOf(a, { from, to })).sort((x, y) => y.hours - x.hours);
  const active = items.filter((x) => x.counted).map((x) => x.activity);
  const capacityDays = workDays(from, to);
  const plannedHours = items.reduce((s, x) => s + x.hours, 0);
  return {
    total: rows.length,
    active: active.length,
    open: rows.filter((a) => a.status !== 'done').length,
    done: rows.filter((a) => a.status === 'done').length,
    overdue: rows.filter((a) => isOverdue(a)).length,
    held: rows.filter((a) => a.status !== 'done' && onHold(a)).length,
    plannedHours,
    capacityDays,
    items,
  };
}

/** Ubah alokasi jam/hari satu activity (dari rincian workload). */
export async function setAlloc(id, hours) {
  const v = Math.max(0, Math.min(24, Number(hours) || 0));
  await store.update('activities', id, { allocHours: v });
  if (store.mode() === 'cloud' && (await import('./database.service.js')).missingColumns.has('activities.allocHours')) {
    throw new Error('Database perlu diperbarui: jalankan service/database/022_activity_alloc.sql di Supabase (SQL Editor)');
  }
}
