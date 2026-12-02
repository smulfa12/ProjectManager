/**
 * Laporan Aktivitas — rangkuman project / PRL yang dikerjakan seorang user.
 *
 * Per project:
 *   - Tanggal mulai   : Start, atau Date (tanggal input)
 *   - Tanggal submit  : selesai SIT —
 *                         1) step SDLC "SIT" berstatus Done → tanggal selesai aktual
 *                         2) bila tidak ada: perubahan status pertama ke status setelah SIT
 *                            (Submitted, SIT Done, UAT, Live, Done, …) di History
 *                         3) project selesai tanpa catatan SIT: tanggal selesai (perkiraan)
 *   - Tanggal selesai : Selesai Aktual project
 *   - Status (dinilai sampai SIT saja):
 *       PRL → submit dibanding batas SLA permanen: Dalam SLA / Lewat SLA
 *       CR  → submit dibanding Target (timeline), atau rencana step SIT bila Target kosong:
 *             Lebih cepat / Tepat waktu / Lewat timeline
 */
import * as store from './store.service.js';
import * as auth from './auth.service.js';
import * as projects from './project.service.js';
import * as members from './member.service.js';
import * as master from './master.service.js';
import * as sdlc from './sdlc.service.js';
import { today, toISODate, workDays, inRange } from './format.service.js';

/** Status project yang berarti SIT sudah selesai (dipakai bila step SDLC "SIT" tidak ada). */
const AFTER_SIT = /submit|sit\s*(done|selesai|complete|ok|pass)|selesai\s*sit|uat|deploy|live|done|close|bast|finish/i;
const IN_SIT = /sit\s*(in\s*)?progress|on\s*sit/i;

const localDate = (ts) => (ts ? toISODate(new Date(ts)) : '');

/** Step SDLC "SIT" project (bila timeline SDLC sudah dibuat). */
const sitStep = (p) => sdlc.stepActivities(p.id).find((a) => /^sit$/i.test(sdlc.stepName(a).trim())) || null;

/** Tanggal submit (selesai SIT) + sumbernya. */
export function submitOf(p) {
  const step = sitStep(p);
  if (step?.status === 'done' && (step.actualEnd || step.planEnd)) return { date: step.actualEnd || step.planEnd, source: 'Step SIT selesai' };
  const changes = store
    .filter('history', (h) => h.projectId === p.id && (h.changes || []).some((c) => c.field === 'status'))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  for (const h of changes) {
    const c = h.changes.find((x) => x.field === 'status');
    if (c && AFTER_SIT.test(c.to || '') && !IN_SIT.test(c.to || '') && !/cancel/i.test(c.to || '')) return { date: localDate(h.createdAt), source: `Status → ${c.to}` };
  }
  // project sudah selesai tanpa catatan SIT: pakai tanggal selesai sebagai perkiraan
  if (master.isClosed(p.status) && !/cancel/i.test(p.status || '') && p.endDate) return { date: p.endDate, source: 'Perkiraan: tanggal selesai' };
  // status sudah melewati SIT (mis. UAT) tetapi tanggalnya tidak tercatat
  if (AFTER_SIT.test(p.status || '') && !IN_SIT.test(p.status || '') && !/cancel/i.test(p.status || '')) return { date: '', source: '', passed: true };
  return { date: '', source: '' };
}

/** Batas pembanding (sampai SIT): PRL = SLA permanen, CR = Target / rencana step SIT. */
export function limitOf(p) {
  if (sdlc.category(p) === 'PRL') return { date: localDate(p.slaPermDue), source: p.slaPermDue ? 'SLA permanen' : '' };
  if (p.target) return { date: p.target, source: 'Target' };
  const step = sitStep(p);
  return { date: step?.planEnd || '', source: step?.planEnd ? 'Rencana step SIT' : '' };
}

/** Penilaian status sampai SIT → { key, label, tone, days }. */
export function judge(p, submit = submitOf(p), limit = limitOf(p), now = today()) {
  const prl = sdlc.category(p) === 'PRL';
  if (/cancel/i.test(p.status || '')) return { key: 'cancel', label: 'Cancel', tone: 'gray', days: 0 };
  if (!limit.date) return { key: 'none', label: prl ? 'SLA belum diatur' : 'Timeline belum diisi', tone: 'gray', days: 0 };
  if (submit.date) {
    if (submit.date > limit.date) {
      const n = workDays(limit.date, submit.date) - 1;
      return { key: 'late', label: prl ? 'Lewat SLA' : `Lewat timeline${n ? ` ${n} hari kerja` : ''}`, tone: 'red', days: n };
    }
    if (prl) return { key: 'ontime', label: 'Dalam SLA', tone: 'green', days: 0 };
    const n = workDays(submit.date, limit.date) - 1;
    return n > 0 ? { key: 'early', label: `Lebih cepat ${n} hari kerja`, tone: 'teal', days: -n } : { key: 'ontime', label: 'Tepat waktu', tone: 'green', days: 0 };
  }
  if (submit.passed) return { key: 'unknown', label: 'Sudah lewat SIT — tanggal tidak tercatat', tone: 'gray', days: 0 };
  if (now > limit.date) {
    const n = workDays(limit.date, now) - 1;
    return { key: 'late-open', label: `${prl ? 'Lewat SLA' : 'Lewat timeline'} (belum SIT${n ? `, ${n} hari kerja` : ''})`, tone: 'red', days: n };
  }
  const n = workDays(now, limit.date) - 1;
  return { key: 'open', label: `Berjalan${n ? ` — sisa ${n} hari kerja` : ' — batas hari ini'}`, tone: 'blue', days: 0 };
}

/** Peran user di project: PIC MLPT, anggota project, atau punya activity. */
function roleOf(p, m) {
  const roles = [];
  if (m.name && String(p.picMlpt || '').trim().toLowerCase() === m.name.trim().toLowerCase()) roles.push('PIC MLPT');
  if ((p.members || []).some((x) => x.memberId === m.id)) roles.push('Member');
  if (!roles.length && store.find('activities', (a) => a.projectId === p.id && a.memberId === m.id)) roles.push('Activity');
  return roles;
}

/** User yang boleh dipilih: admin → semua user, selain admin → dirinya sendiri. */
export function selectableMembers() {
  const me = auth.currentMember();
  return auth.isAdmin() ? members.visible() : me ? [me] : [];
}

/**
 * Baris laporan.
 * memberId '' (khusus admin) = semua user. range = periode tanggal mulai.
 */
export function build({ memberId = '', range = { from: '', to: '' }, cat = '', result = '' } = {}) {
  const me = auth.currentMember();
  const id = auth.isAdmin() ? memberId : me?.id || '__none__';
  const m = id ? store.get('members', id) : null;
  if (id && !m) return [];
  return projects
    .list()
    .map((p) => {
      const roles = m ? roleOf(p, m) : [];
      if (m && !roles.length) return null;
      const category = sdlc.category(p);
      const submit = submitOf(p);
      const limit = limitOf(p);
      const status = judge(p, submit, limit);
      return { p, roles, category, start: p.startDate || p.date || '', submit, limit, end: p.endDate || '', status, closed: master.isClosed(p.status) };
    })
    .filter(Boolean)
    .filter((r) => inRange(r.start, range))
    .filter((r) => !cat || r.category === cat)
    .filter((r) => !result || (result === 'late' ? r.status.key.startsWith('late') : r.status.key === result))
    .sort((a, b) => (b.start || '').localeCompare(a.start || '') || (a.p.code || '').localeCompare(b.p.code || ''));
}

/** Ringkasan jumlah per hasil. */
export function summary(rows) {
  const n = (fn) => rows.filter(fn).length;
  return {
    total: rows.length,
    cr: n((r) => r.category === 'CR'),
    prl: n((r) => r.category === 'PRL'),
    submitted: n((r) => r.submit.date),
    done: n((r) => r.end),
    early: n((r) => r.status.key === 'early'),
    ontime: n((r) => r.status.key === 'ontime'),
    late: n((r) => r.status.key.startsWith('late')),
    open: n((r) => r.status.key === 'open'),
  };
}

export const RESULTS = [
  ['', 'Semua status'],
  ['early', 'Lebih cepat'],
  ['ontime', 'Tepat waktu / Dalam SLA'],
  ['late', 'Lewat timeline / SLA'],
  ['open', 'Berjalan'],
  ['none', 'Timeline / SLA belum diisi'],
  ['unknown', 'Tanggal SIT tidak tercatat'],
];
