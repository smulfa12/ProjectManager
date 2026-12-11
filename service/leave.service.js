/**
 * Cuti Tim — jadwal cuti / izin / sakit / dinas member.
 *
 *  - Tim terkait = member satu tim, atau meng-handle client yang sama, atau satu project.
 *  - Tim terkait diberi tahu lewat pop-up reminder harian & notifikasi saat cuti baru dicatat.
 *  - Hari cuti mengurangi kapasitas %workload member.
 */
import * as store from './store.service.js';
import * as auth from './auth.service.js';
import { today, addDays, workDays, dateLabel, fixYear } from './format.service.js';

export const TYPES = [
  { key: 'Cuti', icon: '🌴', tone: 'teal' },
  { key: 'Sakit', icon: '🤒', tone: 'red' },
  { key: 'Izin', icon: '📝', tone: 'amber' },
  { key: 'Dinas', icon: '✈️', tone: 'blue' },
  { key: 'Lainnya', icon: '📌', tone: 'gray' },
];
export const typeOf = (k) => TYPES.find((t) => t.key === k) || TYPES[TYPES.length - 1];

export const list = () => store.all('leaves').slice().sort((a, b) => (a.fromDate || '').localeCompare(b.fromDate || '') || (a.toDate || '').localeCompare(b.toDate || ''));
export const get = (id) => store.get('leaves', id);

const overlaps = (l, from, to) => l.fromDate <= to && l.toDate >= from;

/** Cuti yang beririsan dengan rentang. */
export const inRange = (from, to, memberId = '') => list().filter((l) => overlaps(l, from, to) && (!memberId || l.memberId === memberId));

/** Cuti member pada tanggal (null bila tidak cuti). */
export const onLeave = (memberId, date = today()) => list().find((l) => l.memberId === memberId && l.fromDate <= date && l.toDate >= date) || null;

/** Hari kerja cuti member dalam rentang (½ hari dihitung 0,5). */
export function leaveDays(memberId, from, to) {
  return inRange(from, to, memberId).reduce((s, l) => {
    const n = workDays(l.fromDate > from ? l.fromDate : from, l.toDate < to ? l.toDate : to);
    return s + (l.halfDay ? n / 2 : n);
  }, 0);
}

/** Durasi cuti (hari kerja). */
export const duration = (l) => (l.halfDay ? 0.5 : 1) * workDays(l.fromDate, l.toDate);

/** Status relatif hari ini. */
export function phase(l, t = today()) {
  if (l.toDate < t) return { key: 'past', label: 'Selesai', tone: 'gray' };
  if (l.fromDate <= t) return { key: 'now', label: 'Sedang cuti', tone: 'green' };
  return { key: 'soon', label: 'Akan datang', tone: 'blue' };
}

/** Member yang terkait dengan member m: satu tim, client sama, atau satu project. */
export function relatedIds(m) {
  if (!m) return new Set();
  const ids = new Set();
  const clients = new Set(m.clientIds || []);
  store.all('members').forEach((x) => {
    if (x.id === m.id || x.active === false) return;
    if ((m.team && x.team === m.team) || (x.clientIds || []).some((c) => clients.has(c))) ids.add(x.id);
  });
  store.all('projects').forEach((p) => {
    const mem = (p.members || []).map((x) => x.memberId);
    if (mem.includes(m.id)) mem.forEach((id) => id !== m.id && ids.add(id));
  });
  return ids;
}

/** Cuti rekan terkait (untuk user login) mulai hari ini s/d n hari ke depan. */
export function forColleagues(me, days = 7) {
  if (!me) return [];
  const rel = relatedIds(me);
  const t = today();
  return inRange(t, addDays(t, days)).filter((l) => rel.has(l.memberId));
}

/** Activity member yang belum selesai & beririsan dengan cuti (perlu backup). */
export const impacted = (l) =>
  store.all('activities').filter((a) => a.memberId === l.memberId && a.status !== 'done' && a.planStart && a.planEnd && a.planStart <= l.toDate && a.planEnd >= l.fromDate);

/** Boleh ubah cuti ini? admin / PM, atau cutinya sendiri. */
export const canEdit = (memberId) => auth.isAdmin() || auth.currentMember()?.role === 'pm' || auth.currentMember()?.id === memberId;

export async function save(id, input) {
  const data = {
    memberId: input.memberId || '',
    fromDate: fixYear(input.fromDate),
    toDate: fixYear(input.toDate || input.fromDate),
    type: typeOf(input.type).key,
    halfDay: Boolean(input.halfDay),
    backupId: input.backupId || '',
    note: String(input.note || '').trim(),
  };
  if (!data.memberId) throw new Error('Member wajib dipilih');
  if (!data.fromDate) throw new Error('Tanggal mulai wajib diisi');
  if (data.toDate < data.fromDate) throw new Error('Tanggal selesai tidak boleh sebelum tanggal mulai');
  if (data.backupId === data.memberId) throw new Error('Backup tidak boleh orang yang sama');
  if (!canEdit(data.memberId)) throw new Error('Hanya admin / PM atau yang bersangkutan yang bisa mencatat cuti ini');
  const clash = list().find((l) => l.id !== id && l.memberId === data.memberId && overlaps(l, data.fromDate, data.toDate));
  if (clash) throw new Error(`Sudah ada ${clash.type} ${dateLabel(clash.fromDate)} – ${dateLabel(clash.toDate)} untuk member ini`);
  if (id) return store.update('leaves', id, data);
  return store.add('leaves', { ...data, byEmail: auth.currentUser()?.email || '' });
}

export const remove = (id) => store.remove('leaves', id);

/* ---------- Notifikasi cuti baru (realtime) ---------- */

const SEEN_KEY = 'pm.leaves.seen';
const seen = () => {
  try {
    return new Set(JSON.parse(localStorage.getItem(SEEN_KEY)) || []);
  } catch {
    return new Set();
  }
};

/**
 * Cuti rekan terkait yang baru (belum pernah dilihat di browser ini) dan belum lewat.
 * Pertama kali dipanggil: semua cuti yang ada dianggap sudah dilihat (tidak membanjiri notifikasi).
 */
export function takeNew(me) {
  if (!me) return [];
  const known = seen();
  const first = !localStorage.getItem(SEEN_KEY);
  const rel = relatedIds(me);
  const t = today();
  const fresh = first ? [] : list().filter((l) => !known.has(l.id) && l.toDate >= t && rel.has(l.memberId));
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify(list().map((l) => l.id)));
  } catch { /* abaikan */ }
  return fresh;
}
