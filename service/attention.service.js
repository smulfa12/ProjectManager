/**
 * Attention Service — catatan "Need Attention" per client:
 * hal yang perlu diperhatikan / ditindaklanjuti (isu, risiko, eskalasi, komitmen ke bank, dll.).
 * Data di tabel pm_attention (migrasi 017). Akses mengikuti client yang di-handle user.
 */
import * as store from './store.service.js';
import * as auth from './auth.service.js';
import * as projects from './project.service.js';
import { today, inRange } from './format.service.js';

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
