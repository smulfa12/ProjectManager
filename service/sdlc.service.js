/**
 * SDLC Service — tahapan (step) SDLC untuk CR dan PRL.
 * Diatur di menu Setting SDLC:
 *   - SDLC umum (semua client)       → pm_settings 'pm.sdlc'          { CR: [...], PRL: [...] }
 *   - SDLC khusus client (opsional) → pm_settings 'pm.sdlc.clients'  { [clientId]: { CR?: [...], PRL?: [...] } }
 *     Client tanpa SDLC khusus memakai SDLC umum.
 *
 *  - Kategori tiket: PRL (tipe ber-SLA, default PRL) atau CR (tipe lainnya).
 *  - "Generate timeline" membuat 1 activity per step berurutan (durasi hari kerja) mulai dari
 *    Start project (PRL: waktu lapor), di-assign ke member project dengan tim yang sama
 *    (fallback PIC MLPT). Activity ber-id "sdlc-<project>-<n>" → tampil di Gantt, Kanban & reminder.
 *  - Durasi step:
 *      CR  → Development, SIT & UAT mengikuti rincian mandays project (tab Mandays), step lain dari setting.
 *      PRL → menyesuaikan SLA: step s/d "Solusi Sementara" selesai ≤ batas SLA sementara,
 *            step berikutnya s/d "Solusi Permanen" selesai ≤ batas SLA permanen
 *            (durasi setting dipakai sebagai perbandingan); step sesudahnya memakai durasi setting.
 */
import * as store from './store.service.js';
import * as master from './master.service.js';
import * as sla from './sla.service.js';
import * as mandays from './mandays.service.js';
import { today, addDays, addWorkdays, nextWorkday, workDays, toISODate } from './format.service.js';

export const CATEGORIES = [
  { key: 'CR', label: 'CR / Project', icon: '🛠️' },
  { key: 'PRL', label: 'PRL', icon: '🚨' },
];

export const DEFAULT = {
  CR: [
    { name: 'Requirement Gathering', days: 5, team: 'Business Analyst' },
    { name: 'Analisa & FSD', days: 5, team: 'Business Analyst' },
    { name: 'Approval CR', days: 5, team: 'Business Analyst' },
    { name: 'Development', days: 10, team: 'Developer' },
    { name: 'SIT', days: 5, team: 'QA' },
    { name: 'UAT', days: 5, team: 'QA' },
    { name: 'Deployment / Live', days: 2, team: 'Support' },
    { name: 'BAST', days: 3, team: 'Business Analyst' },
  ],
  PRL: [
    { name: 'Analisa Masalah', days: 1, team: 'Support' },
    { name: 'Solusi Sementara', days: 1, team: 'Developer' },
    { name: 'Perbaikan Program', days: 5, team: 'Developer' },
    { name: 'SIT', days: 2, team: 'QA' },
    { name: 'UAT', days: 2, team: 'QA' },
    { name: 'Deploy / Solusi Permanen', days: 1, team: 'Support' },
    { name: 'Closing', days: 1, team: 'Support' },
  ],
};

export const all = () => ({ ...DEFAULT, ...store.setting('pm.sdlc', {}) });
export const save = (cat, list) => master.save('pm.sdlc', { ...store.setting('pm.sdlc', {}), [cat]: list });

/* ---------- SDLC khusus client ---------- */

const CLIENT_KEY = 'pm.sdlc.clients';
const clientMap = () => store.setting(CLIENT_KEY, {}) || {};

/** Step khusus client untuk kategori (null bila memakai SDLC umum). */
export function clientSteps(clientId, cat) {
  const list = clientId ? clientMap()[clientId]?.[cat] : null;
  return Array.isArray(list) && list.length ? list : null;
}
export const hasCustom = (clientId, cat) => Boolean(clientSteps(clientId, cat));
/** Id client yang punya SDLC khusus (minimal satu kategori). */
export const customClientIds = () => Object.keys(clientMap()).filter((id) => CATEGORIES.some((c) => hasCustom(id, c.key)));

/** Simpan step khusus client; list null = hapus (kembali ke SDLC umum). */
export function saveClient(clientId, cat, list) {
  const map = { ...clientMap() };
  const cur = { ...(map[clientId] || {}) };
  if (list && list.length) cur[cat] = list;
  else delete cur[cat];
  if (Object.keys(cur).length) map[clientId] = cur;
  else delete map[clientId];
  return master.save(CLIENT_KEY, map);
}

/** Step SDLC: khusus client bila ada, selain itu SDLC umum. */
export const steps = (cat, clientId = '') => clientSteps(clientId, cat) || all()[cat] || [];
/** Step SDLC yang berlaku untuk project (kategori & client-nya). */
export const stepsFor = (p) => {
  const list = steps(category(p), p?.clientId);
  // PRL tanpa solusi sementara: step "Solusi Sementara" tidak dipakai
  return category(p) === 'PRL' && sla.noTempSolution(p) ? list.filter((s) => !isTempStep(s)) : list;
};
/**
 * Step yang masuk %workload member. Bisa diatur per step di Setting SDLC (centang "Masuk workload");
 * bila belum diatur: hanya Requirement Gathering, Development & SIT (step menunggu seperti
 * Approval, UAT, Deployment, BAST tidak dihitung).
 */
export const WORKLOAD_RE = /requirement|develop|\bsit\b/i;
export const countsWorkload = (s) => (typeof s?.workload === 'boolean' ? s.workload : WORKLOAD_RE.test(s?.name || ''));
/** Activity step SDLC ini dihitung di %workload? */
export function stepCountsWorkload(a) {
  const name = stepName(a);
  const p = store.get('projects', a.projectId);
  const step = p ? stepsFor(p).find((x) => x.name.toLowerCase() === name.toLowerCase()) : null;
  return step ? countsWorkload(step) : WORKLOAD_RE.test(name);
}
/** Step solusi sementara (workaround) pada SDLC PRL. */
export const isTempStep = (s) => /sementara|workaround/i.test(s?.name || '');
/** Nama semua step (umum + khusus client) berurutan — untuk mengurutkan pengelompokan per step. */
export function allStepNames(cat) {
  const lists = [all()[cat] || [], ...Object.values(clientMap()).map((c) => c?.[cat] || [])];
  return [...new Set(lists.flat().map((s) => s.name))];
}

/** Kategori SDLC project: PRL (tipe ber-SLA) atau CR. */
export const category = (p) => (sla.applies(p) ? 'PRL' : 'CR');

const PREFIX = (pid) => `sdlc-${pid}-`;
export const isStepActivity = (a) => String(a?.id || '').startsWith('sdlc-');
/** Nama step dari activity SDLC (judul "[Step] ..."). */
export const stepName = (a) => (isStepActivity(a) ? (/^\[([^\]]+)\]/.exec(a.title) || [])[1] || '' : '');

/** Activity step SDLC milik project (urut sesuai step di setting, step lain di akhir). */
export function stepActivities(pid) {
  const p = store.get('projects', pid);
  const order = p ? stepsFor(p).map((s) => s.name.toLowerCase()) : [];
  const rank = (a) => {
    const i = order.indexOf(stepName(a).toLowerCase());
    return i < 0 ? 999 : i;
  };
  return store.filter('activities', (a) => a.id.startsWith(PREFIX(pid))).sort((a, b) => rank(a) - rank(b) || (a.planStart || '').localeCompare(b.planStart || ''));
}

/** Activity step berdasarkan nama step (bukan nomor urut — aman bila step diurutkan ulang). */
const findStep = (acts, name) => acts.find((a) => stepName(a).toLowerCase() === name.toLowerCase()) || null;

/** Tanggal mulai timeline: Start → (PRL) waktu lapor → Date → hari ini. */
function startOf(p) {
  const rep = category(p) === 'PRL' && p.reportedAt ? p.reportedAt.slice(0, 10) : '';
  return nextWorkday(p.startDate || rep || p.date || today());
}

/** Member untuk step: anggota project dengan tim sama, lalu PIC MLPT. */
function memberFor(p, step) {
  const ids = (p.members || []).map((x) => x.memberId);
  const byTeam = step.team && ids.map((id) => store.get('members', id)).find((m) => m && m.team === step.team);
  if (byTeam) return byTeam.id;
  const pic = store.find('members', (m) => m.name && m.name.toLowerCase() === String(p.picMlpt || '').toLowerCase());
  return pic?.id || '';
}

/** Rencana jadwal default (berurutan, hari kerja). */
export function plan(p) {
  let cursor = startOf(p);
  return stepsFor(p).map((s, i) => {
    const planStart = nextWorkday(cursor);
    const planEnd = addWorkdays(planStart, Number(s.days) || 1);
    cursor = addDays(planEnd, 1);
    return { index: i + 1, ...s, planStart, planEnd };
  });
}

/* ---------- PRL: jadwal menyesuaikan SLA ---------- */

const dueDate = (iso) => (iso ? toISODate(new Date(iso)) : '');

/** Kelompok step PRL yang dibatasi SLA: [{ from, to, due, kind }]. */
export function slaGroups(p, list = stepsFor(p)) {
  if (category(p) !== 'PRL') return [];
  const groups = [];
  const temp = dueDate(p.slaTempDue);
  const perm = dueDate(p.slaPermDue);
  const iTemp = list.findIndex(isTempStep);
  const iPerm = list.findIndex((s) => /permanen/i.test(s.name));
  let from = 0;
  if (temp && iTemp >= 0) {
    groups.push({ from: 0, to: iTemp, due: temp, kind: 'SLA sementara' });
    from = iTemp + 1;
  }
  if (perm && iPerm >= from) groups.push({ from, to: iPerm, due: perm, kind: 'SLA permanen' });
  return groups;
}

/**
 * Bagi hari kerja dari start s/d due ke beberapa step secara proporsional (bobot = durasi setting).
 * Bila jendelanya sempit (mis. SLA dalam jam), beberapa step bisa jatuh di hari yang sama.
 * null bila batas sudah lewat (step memakai durasi normal).
 */
function fitWindow(start, due, weights) {
  const days = [];
  for (let d = nextWorkday(start); d <= due && days.length < 400; d = nextWorkday(addDays(d, 1))) days.push(d);
  if (!days.length) return null;
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  let cum = 0;
  let prevEnd = -1;
  return weights.map((w) => {
    cum += w;
    const s = Math.min(prevEnd + 1, days.length - 1);
    const e = Math.max(s, Math.ceil((cum / total) * days.length) - 1);
    prevEnd = e;
    return { planStart: days[s], planEnd: days[e] };
  });
}

/** Keterangan sumber durasi untuk kartu SDLC. */
export function durationSource(p) {
  if (category(p) === 'PRL') return slaGroups(p).length ? 'sla' : '';
  return Object.keys(mandays.stepDays(p, stepsFor(p))).length ? 'mandays' : '';
}

/** Durasi step (hari kerja): durasi rencana yang sudah ada (menghargai edit manual), atau dari setting. */
const durationOf = (a, s) => (a?.planStart && a?.planEnd ? workDays(a.planStart, a.planEnd) : 0) || Number(s.days) || 1;

/**
 * Buat / sinkron activity step SDLC.
 *  reset=false: step yang sudah ada tetap (tanggal & progress tidak diubah), hanya judul disesuaikan;
 *               step yang belum ada dibuat menyambung step sebelumnya.
 *  reset=true : HITUNG ULANG DARI REALISASI —
 *               step selesai  → jadwal berikutnya mulai sehari kerja setelah tanggal selesai aktual;
 *               step berjalan → rencana mulai = mulai aktual, durasi tetap;
 *               step belum dikerjakan → digeser menyambung step sebelumnya, durasi tetap.
 * Antrian: step pertama yang belum selesai = To Do, step setelahnya = Backlog.
 * Step yang sudah tidak ada di setting dihapus bila belum dikerjakan.
 */
export async function generate(p, { reset = false } = {}) {
  const list = stepsFor(p);
  const existing = stepActivities(p.id);
  const res = { created: 0, updated: 0, removed: 0 };
  let nextNo = existing.reduce((m, a) => Math.max(m, Number(a.id.slice(PREFIX(p.id).length)) || 0), 0) + 1;
  let cursor = startOf(p);
  let queued = false; // sudah ada step yang menjadi To Do / berjalan?
  const mdDays = category(p) === 'CR' ? mandays.stepDays(p, list) : {}; // CR: Dev/SIT/UAT dari mandays
  const groups = slaGroups(p, list); // PRL: jendela SLA
  const alloc = {};
  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    const before = findStep(existing, s.name);
    // durasi mandays dipakai saat membuat step baru / hitung ulang (jadwal yang sudah ada tidak diubah saat sinkron)
    const dur = mdDays[i] && (reset || !before) ? mdDays[i] : durationOf(before, s);
    const done = before?.status === 'done';
    const started = before && (before.actualStart || ['progress', 'review'].includes(before.status));
    let planStart;
    let planEnd;
    if (before && !reset) {
      planStart = before.planStart || nextWorkday(cursor);
      planEnd = before.planEnd || addWorkdays(planStart, dur);
    } else if (done) {
      planStart = before.planStart;
      planEnd = before.planEnd;
    } else if (started && before.actualStart) {
      planStart = before.actualStart;
      planEnd = addWorkdays(planStart, dur);
    } else {
      // PRL: bagi sisa jendela SLA ke step-step dalam kelompoknya
      const g = groups.find((x) => i >= x.from && i <= x.to);
      if (g && !(i in alloc)) {
        const idx = [];
        for (let j = i; j <= g.to; j++) idx.push(j);
        const fit = fitWindow(cursor, g.due, idx.map((j) => Number(list[j].days) || 1));
        if (fit) idx.forEach((j, k) => (alloc[j] = fit[k]));
      }
      if (alloc[i]) {
        planStart = alloc[i].planStart;
        planEnd = alloc[i].planEnd;
      } else {
        planStart = nextWorkday(cursor);
        planEnd = addWorkdays(planStart, dur);
      }
    }
    // langkah berikutnya mulai sehari setelah step ini selesai (aktual bila sudah selesai)
    const endForNext = done && reset ? before.actualEnd || before.planEnd : planEnd;
    cursor = addDays(endForNext, 1);

    // status antrian
    let status = before?.status || 'backlog';
    if (!done) {
      if (started) queued = true;
      else if (!queued) {
        status = 'todo';
        queued = true;
      } else if (status === 'todo' && !Number(before?.progress)) status = 'backlog';
    }
    const data = {
      projectId: p.id,
      title: `[${s.name}] ${p.jiraNo || p.code} ${p.title || ''}`.trim(),
      description: `Step SDLC ${category(p)} ${i + 1}/${list.length}: ${s.name}${s.team ? ' · tim ' + s.team : ''}`,
      planStart,
      planEnd,
      planHours: workDays(planStart, planEnd) * 8,
      status,
    };
    if (!before) {
      await store.add('activities', { id: `${PREFIX(p.id)}${nextNo++}`, ...data, memberId: memberFor(p, s), progress: 0, priority: 'medium', actualStart: '', actualEnd: '' });
      res.created++;
    } else if (Object.keys(data).some((k) => String(before[k] ?? '') !== String(data[k] ?? ''))) {
      await store.update('activities', before.id, data);
      res.updated++;
    }
  }
  const names = list.map((s) => s.name.toLowerCase());
  for (const a of existing.filter((x) => !names.includes(stepName(x).toLowerCase()))) {
    if (['todo', 'backlog'].includes(a.status) && !Number(a.progress)) {
      await store.remove('activities', a.id);
      res.removed++;
    }
  }
  return res;
}

/** Setelah satu step selesai: step berikutnya yang masih Backlog naik ke To Do. */
export async function promoteNext(projectId) {
  if (!projectId) return;
  const next = stepActivities(projectId).find((a) => a.status !== 'done');
  if (next && next.status === 'backlog') await store.update('activities', next.id, { status: 'todo' });
}

/** Status step: step aktif = step pertama yang belum selesai. */
export function progress(p) {
  const acts = stepActivities(p.id);
  const list = stepsFor(p);
  const current = list.map((s) => findStep(acts, s.name)).find((a) => a && a.status !== 'done');
  return list.map((s, i) => {
    const a = findStep(acts, s.name);
    return { index: i + 1, ...s, activity: a, done: a?.status === 'done', current: a && a === current, late: a && a.status !== 'done' && a.planEnd && a.planEnd < today() };
  });
}
