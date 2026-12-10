/**
 * Attention Service — catatan "Need Attention" per client:
 * hal yang perlu diperhatikan / ditindaklanjuti (isu, risiko, eskalasi, komitmen ke bank, dll.).
 * Data di tabel pm_attention (migrasi 017). Akses mengikuti client yang di-handle user.
 */
import * as store from './store.service.js';
import * as auth from './auth.service.js';
import * as projects from './project.service.js';
import * as master from './master.service.js';
import * as sla from './sla.service.js';
import * as sdlc from './sdlc.service.js';
import * as activities from './activity.service.js';
import { today, inRange, diffDays } from './format.service.js';

export const PRIORITIES = [
  { key: 'Tinggi', tone: 'red', rank: 0 },
  { key: 'Sedang', tone: 'amber', rank: 1 },
  { key: 'Rendah', tone: 'blue', rank: 2 },
];
export const STATUSES = [
  { key: 'Open', tone: 'red' },
  { key: 'On Progress', tone: 'blue' },
  { key: 'Done', tone: 'green' },
];
export const priorityOf = (k) => PRIORITIES.find((p) => p.key === k) || PRIORITIES[1];
export const statusOf = (k) => STATUSES.find((s) => s.key === k) || STATUSES[0];
export const isDone = (a) => a.status === 'Done';
export const isLate = (a) => !isDone(a) && a.dueDate && a.dueDate < today();

/** Urutan: belum selesai dulu → prioritas → target terdekat → terbaru. */
const order = (a, b) =>
  isDone(a) - isDone(b) || priorityOf(a.priority).rank - priorityOf(b.priority).rank || (a.dueDate || '9').localeCompare(b.dueDate || '9') || b.createdAt.localeCompare(a.createdAt);

/** Catatan yang boleh dilihat user ini. filter: { clientId, scope: 'open'|'done'|'', priority, q } */
export function list({ clientId = '', scope = 'open', priority = '', q = '' } = {}) {
  const allowed = new Set(auth.allowedClientIds());
  const s = q.trim().toLowerCase();
  return store
    .filter('attention', (a) => allowed.has(a.clientId))
    .filter((a) => !clientId || a.clientId === clientId)
    .filter((a) => (scope === 'open' ? !isDone(a) : scope === 'done' ? isDone(a) : true))
    .filter((a) => !priority || a.priority === priority)
    .filter((a) => !s || [a.title, a.detail, a.action, a.pic, projects.get(a.projectId)?.jiraNo].some((x) => String(x || '').toLowerCase().includes(s)))
    .sort(order);
}

/** Untuk laporan: belum selesai (semua) + yang selesai di dalam periode. */
export function forReport({ clientId = '', from = '', to = '' } = {}) {
  return list({ clientId, scope: '' }).filter((a) => !isDone(a) || inRange((a.doneAt || a.updatedAt || '').slice(0, 10), { from, to }));
}

export const openCount = (clientId) => list({ clientId, scope: 'open' }).length;

function clean(input) {
  const out = {
    clientId: input.clientId || '',
    projectId: input.projectId || '',
    title: String(input.title || '').trim(),
    detail: String(input.detail || '').trim(),
    action: String(input.action || '').trim(),
    priority: PRIORITIES.some((p) => p.key === input.priority) ? input.priority : 'Sedang',
    status: STATUSES.some((s) => s.key === input.status) ? input.status : 'Open',
    pic: String(input.pic || '').trim(),
    dueDate: input.dueDate || '',
  };
  if (!out.clientId) throw new Error('Pilih client');
  if (!out.title) throw new Error('Judul catatan wajib diisi');
  if (!auth.canClient(out.clientId)) throw new Error('Anda tidak meng-handle client ini');
  return out;
}

export async function save(id, input) {
  const data = clean(input);
  const before = id ? store.get('attention', id) : null;
  // tanggal selesai dicatat saat status jadi Done
  data.doneAt = data.status === 'Done' ? before?.doneAt || new Date().toISOString() : '';
  if (id) return store.update('attention', id, data);
  return store.add('attention', { ...data, createdBy: auth.currentUser()?.email || '' });
}

export const setStatus = (id, status) => save(id, { ...store.get('attention', id), status });

export const remove = (id) => store.remove('attention', id);

/* ---------- Saran Need Attention (dideteksi otomatis dari data project) ---------- */

export const NO_RESPONSE_DAYS = 30;
const NEW_DAYS = 30;
const BLOCKER_RE = /block|kendala|hambat|\bhold\b|on hold|pending|tertunda|delay|stuck|eskalasi/i;
const STRATEGIC_RE = /new business|\bojk\b|regulasi|regulator|bank indonesia|\bBI\b|\bLPS\b|ppatk|kepatuhan|compliance|mandatory|audit|strategis/i;

export const SUGGEST_RULES = [
  { key: 'noresp', label: 'No response > 1 bulan', hint: 'Status Approval / UAT tanpa update lebih dari 1 bulan', icon: '📭', priority: 'Tinggi' },
  { key: 'delay', label: 'Potensi delay / Blocker', hint: 'Lewat target, SLA lewat, atau ada kata blocker/kendala/pending/hold', icon: '🚧', priority: 'Tinggi' },
  { key: 'strategic', label: 'Req baru & strategis', hint: 'New Business, OJK, BI, regulasi, compliance, audit, dsb.', icon: '⭐', priority: 'Sedang' },
  { key: 'nopid', label: 'CR tanpa PID', hint: 'CR / Project yang belum punya PID (Project ID Sistem)', icon: '🆔', priority: 'Sedang' },
];
export const ruleOf = (k) => SUGGEST_RULES.find((r) => r.key === k);

/** Update terakhir (catatan / perubahan) project. */
const lastTouch = (p) => (projects.history(p.id).find((h) => h.action !== 'create')?.createdAt || p.createdAt || p.date || '').slice(0, 10);
const lastNote = (p) => projects.history(p.id).find((h) => h.action !== 'create' && h.note)?.note || '';

/** Alasan per aturan untuk satu project ({ ruleKey: [teks] }). */
export function detect(p) {
  const t = today();
  const out = {};
  const add = (k, text) => (out[k] = [...(out[k] || []), text]);
  // 1. no response > 1 bulan di Approval / UAT
  if (/approv|uat/i.test(p.status || '')) {
    const since = lastTouch(p);
    const d = since ? diffDays(since, t) : 0;
    if (d > NO_RESPONSE_DAYS) add('noresp', `Status ${p.status}, tanpa update ${d} hari (sejak ${since})`);
  }
  // 2. potensi delay / blocker
  // (project yang sedang di-hold tidak dianggap delay)
  if (!activities.isHeld(p)) {
    if (p.target && p.target < t) add('delay', `Lewat target ${diffDays(p.target, t)} hari (${p.target})`);
    if (sla.applies(p) && p.slaTempDue) {
      const st = sla.status(p);
      if (st.temp.key === 'overdue') add('delay', 'SLA solusi sementara lewat');
      if (st.perm.key === 'overdue') add('delay', 'SLA solusi permanen lewat');
    }
    const blk = [['Status', p.status], ['Remark', p.remark], ['Outstanding', p.outstanding], ['Update terakhir', lastNote(p)]].find(([, v]) => BLOCKER_RE.test(v || ''));
    if (blk) add('delay', `${blk[0]}: "${String(blk[1]).slice(0, 120)}"`);
  }
  // 3. request baru & strategis
  const hay = [p.title, p.type, p.module, p.outstanding, p.remark, p.notes, p.crNo].join(' ');
  const m = hay.match(STRATEGIC_RE);
  if (m) {
    const age = p.date ? diffDays(p.date, t) : null;
    add('strategic', `Kata kunci "${m[0]}"${age != null && age <= NEW_DAYS ? ` · request baru (${age} hari)` : ''}`);
  }
  // 4. CR tanpa PID
  if (sdlc.category(p) === 'CR' && !master.isNoCost(p.type) && !String(p.systemId || '').trim()) add('nopid', `${p.type || 'CR'} belum punya PID (Project ID Sistem)`);
  return out;
}

const DISMISS_KEY = 'pm.attention.dismissed';
const dismissed = () => {
  try {
    return JSON.parse(localStorage.getItem(DISMISS_KEY)) || {};
  } catch {
    return {};
  }
};
/** Sembunyikan satu saran (disimpan di browser ini). */
export function dismiss(projectId, rule) {
  const d = dismissed();
  d[`${projectId}:${rule}`] = today();
  try {
    localStorage.setItem(DISMISS_KEY, JSON.stringify(d));
  } catch { /* abaikan */ }
}
export function undismissAll() {
  try {
    localStorage.removeItem(DISMISS_KEY);
  } catch { /* abaikan */ }
}

/**
 * Saran: project belum selesai yang memenuhi aturan dan BELUM punya catatan Need Attention terbuka.
 * → [{ rule, project, reasons }], urut aturan lalu client.
 */
export function suggestions({ clientId = '' } = {}) {
  const allowed = new Set(auth.allowedClientIds());
  const covered = new Set(list({ scope: 'open' }).map((a) => a.projectId).filter(Boolean));
  const hidden = dismissed();
  const out = [];
  projects
    .list()
    .filter((p) => allowed.has(p.clientId) && (!clientId || p.clientId === clientId) && !master.isClosed(p.status) && !covered.has(p.id))
    .forEach((p) => {
      Object.entries(detect(p)).forEach(([rule, reasons]) => {
        if (!hidden[`${p.id}:${rule}`]) out.push({ rule, project: p, reasons });
      });
    });
  const idx = (k) => SUGGEST_RULES.findIndex((r) => r.key === k);
  return out.sort((a, b) => idx(a.rule) - idx(b.rule) || a.project.clientId.localeCompare(b.project.clientId) || (a.project.target || '9').localeCompare(b.project.target || '9'));
}

export const hiddenCount = () => Object.keys(dismissed()).length;
