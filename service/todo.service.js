/**
 * To-do pribadi (kartu "Fokus Saya" di Dashboard).
 *
 *  - Terlihat: to-do ber-client (dari project atau dipilih) terlihat oleh semua yang meng-handle
 *    client itu (admin: semua). Tanpa client = pribadi. Hanya pemilik yang bisa mengubah.
 *    Dibatasi juga di database / RLS (migrasi 025 & 026).
 *  - Input cepat: "Telpon PIC bank #BV-5600 besok" → tanggal & project dikenali dari kalimat.
 *  - To-do bisa dijadikan activity; to-do ikut dianggap selesai saat activity-nya Done.
 *  - Assign: "@afifah" → to-do dikerjakan Afifah (assigneeId). Muncul di To-do saya penerima
 *    ("dari …") & pembuat ("→ …"). Penerima hanya bisa centang selesai / tunda tanggal; pembuat
 *    mengubah isi, penerima & menghapus (dijaga juga di database, migrasi 030).
 *  - Baris dengan fuKey = penanda "Sudah di-follow up" untuk item follow up otomatis:
 *    item disembunyikan sampai snoozeUntil, atau muncul lagi bila jadi lebih mendesak.
 */
import * as store from './store.service.js';
import * as auth from './auth.service.js';
import * as db from './database.service.js';
import * as projects from './project.service.js';
import * as clients from './client.service.js';
import { today, addDays, nextWorkday, addWorkdays, fixYear } from './format.service.js';

export const available = () => store.mode() === 'local' || !db.missingTables.has('pm_todos');
// selalu user yang benar-benar login (bukan "lihat sebagai") — to-do bersifat pribadi
const me = () => auth.realMember();
/** Sedang "lihat sebagai" user lain → to-do pribadi tidak ditampilkan. */
export const viewingOther = () => Boolean(auth.currentMember() && auth.currentMember().id !== auth.realMember()?.id);

/** To-do milik saya: yang saya buat + yang di-assign ke saya. */
const mine = () => {
  const m = me();
  return m && !viewingOther() ? store.filter('todos', (t) => t.memberId === m.id || (t.assigneeId === m.id && !t.fuKey)) : [];
};

/* ---------- Assign ---------- */

/** Yang harus mengerjakan: penerima, atau pembuatnya sendiri. */
export const responsible = (t) => t.assigneeId || t.memberId;
/** Saya pembuat to-do ini? (boleh mengubah semuanya) */
export const isOwner = (t) => Boolean(t && me() && t.memberId === me().id);
/** To-do dari orang lain yang di-assign ke saya. */
export const isFromOther = (t) => Boolean(t && me() && t.assigneeId === me().id && t.memberId !== me().id);
/** To-do saya yang di-assign ke orang lain. */
export const isToOther = (t) => Boolean(t && t.assigneeId && isOwner(t) && t.assigneeId !== me().id);
/** Database sudah mendukung assign? (migrasi 030) */
export const assignAvailable = () => store.mode() === 'local' || !db.missingColumns.has('todos.assigneeId');

/** Member yang bisa dipilih sebagai penerima: semua user aktif. */
export const assignees = () => store.filter('members', (m) => m.active !== false && m.name).sort((a, b) => a.name.localeCompare(b.name));
/** Nama panggilan untuk @: bagian depan email, atau nama depan. */
export const handleOf = (m) => String((m.email || '').split('@')[0] || m.name.split(/\s+/)[0]).toLowerCase();
const flat = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** "@afifah" → member. Cocok dengan email depan, nama depan, nama tanpa spasi, atau awalan yang unik. */
export function findMember(q) {
  q = String(q || '').toLowerCase().replace(/[.,;:!?]+$/, '');
  if (!q) return null;
  const all = assignees();
  const one = (list) => (list.length === 1 ? list[0] : null);
  return (
    one(all.filter((m) => handleOf(m) === q)) ||
    one(all.filter((m) => m.name.split(/\s+/)[0].toLowerCase() === q)) ||
    one(all.filter((m) => flat(m.name) === flat(q))) ||
    one(all.filter((m) => [handleOf(m), m.name.toLowerCase(), ...m.name.toLowerCase().split(/\s+/)].some((v) => v.startsWith(q))))
  );
}

/** To-do baru dari rekan yang belum saya lihat (untuk lonceng). */
export const newAssigned = () => mine().filter((t) => isFromOther(t) && !t.seenAt && !isDone(t));

/** Tandai to-do dari rekan sudah dilihat. */
export async function markSeen(list = newAssigned()) {
  if (viewingOther() || !list.length) return;
  const at = new Date().toISOString();
  for (const t of list) await store.update('todos', t.id, { seenAt: at });
}

/** Selesai = dicentang, atau activity hasil to-do ini sudah Done. */
export function doneAt(t) {
  if (t.doneAt) return t.doneAt;
  const a = t.activityId ? store.get('activities', t.activityId) : null;
  return a?.status === 'done' ? a.actualEnd || a.updatedAt || today() : '';
}
export const isDone = (t) => Boolean(doneAt(t));
const doneDay = (t) => String(doneAt(t)).slice(0, 10);

/** To-do (bukan penanda follow up). */
export const list = () => mine().filter((t) => !t.fuKey);

/** Yang tampil di daftar utama: belum selesai + selesai hari ini. */
export function open() {
  const t0 = today();
  return list().filter((t) => !isDone(t) || doneDay(t) >= t0);
}
/** Riwayat: selesai sebelum hari ini (terbaru dulu). */
export const history = () =>
  list()
    .filter((t) => isDone(t) && doneDay(t) < today())
    .sort((a, b) => String(doneAt(b)).localeCompare(String(doneAt(a))));

/** Kelompok daftar utama: Terlambat · Hari ini · Nanti · Tanpa tanggal · Selesai hari ini. */
export function groups() {
  const t0 = today();
  const rows = open().sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || (a.dueDate || '9999').localeCompare(b.dueDate || '9999') || String(a.createdAt).localeCompare(String(b.createdAt)));
  const todo = rows.filter((t) => !isDone(t));
  return [
    ['late', 'Terlambat', todo.filter((t) => t.dueDate && t.dueDate < t0)],
    ['today', 'Hari ini', todo.filter((t) => t.dueDate === t0)],
    ['later', 'Nanti', todo.filter((t) => t.dueDate > t0)],
    ['none', 'Tanpa tanggal', todo.filter((t) => !t.dueDate)],
    ['done', 'Selesai hari ini', rows.filter(isDone)],
  ].filter(([, , items]) => items.length);
}

/** To-do belum selesai yang jatuh tempo pada tanggal (default: hari ini & terlambat). */
const myJob = (t) => responsible(t) === me()?.id;
export const dueOn = (d) => list().filter((t) => myJob(t) && !isDone(t) && t.dueDate === d);
export const overdue = () => list().filter((t) => myJob(t) && !isDone(t) && t.dueDate && t.dueDate < today());

/** To-do terlihat tim? (ber-client & bukan penanda follow up) */
export const isShared = (t) => Boolean(t.clientId) && !t.fuKey;

/**
 * To-do tim per client: semua to-do ber-client yang client-nya boleh diakses user
 * (termasuk milik sendiri), belum selesai + selesai hari ini.
 */
export function team({ clientId = '', memberId = '' } = {}) {
  const t0 = today();
  return store
    .filter('todos', (t) => isShared(t) && auth.canClient(t.clientId) && (!clientId || t.clientId === clientId) && (!memberId || responsible(t) === memberId))
    .filter((t) => !isDone(t) || doneDay(t) >= t0)
    .sort((a, b) => Number(isDone(a)) - Number(isDone(b)) || (a.dueDate || '9999').localeCompare(b.dueDate || '9999'));
}

/* ---------- Input cepat ---------- */

const DAYS = ['minggu', 'senin', 'selasa', 'rabu', 'kamis', 'jumat', 'sabtu'];

/** Tanggal berikutnya untuk nama hari (hari ini → minggu depan). */
function nextDow(dow) {
  const t0 = today();
  const cur = new Date(`${t0}T00:00:00`).getDay();
  return addDays(t0, ((dow - cur + 7) % 7) || 7);
}

/**
 * "Telpon PIC #BV-5600 besok" → { title: 'Telpon PIC', dueDate, projectId, tokens:[…] }.
 * Dikenali: hari ini, besok, lusa, senin…minggu, minggu depan, dd/mm, dd/mm/yy(yy), #No Jira / Uniq ID.
 */
export function parse(text) {
  let s = ` ${String(text || '')} `;
  const tokens = [];
  let dueDate = '';
  let projectId = '';
  let clientId = '';
  let assigneeId = '';
  const take = (re, fn) => {
    const m = s.match(re);
    if (!m) return;
    const v = fn(m);
    if (!v) return;
    s = s.replace(m[0], ' ');
    return v;
  };
  // #tiket
  take(/\s#([\w.-]+)/, (m) => {
    const q = m[1].toLowerCase();
    const p = projects.list().find((x) => [x.jiraNo, x.code].some((v) => v && String(v).toLowerCase() === q));
    if (p) {
      projectId = p.id;
      clientId = p.clientId || '';
      tokens.push({ kind: 'project', label: p.jiraNo || p.code });
      return p.id;
    }
    const c = clients.list().find((x) => String(x.code || '').toLowerCase() === q);
    if (!c) return '';
    clientId = c.id;
    tokens.push({ kind: 'client', label: c.code });
    return c.id;
  });
  // @nama
  take(/\s@([\w.-]+)/, (m) => {
    const mem = findMember(m[1]);
    if (!mem) return '';
    assigneeId = mem.id;
    tokens.push({ kind: 'member', label: mem.name });
    return mem.id;
  });
  const setDate = (d, label) => {
    dueDate = d;
    tokens.push({ kind: 'date', label });
    return d;
  };
  const t0 = today();
  dueDate ||
    take(/\s(hari ini|hr ini)(?=\s)/i, (m) => setDate(t0, m[1])) ||
    take(/\s(besok|bsk)(?=\s)/i, (m) => setDate(addDays(t0, 1), m[1])) ||
    take(/\s(lusa)(?=\s)/i, (m) => setDate(addDays(t0, 2), m[1])) ||
    take(/\s(minggu depan|mgg depan)(?=\s)/i, (m) => setDate(nextDow(1), m[1])) ||
    take(/\s(senin|selasa|rabu|kamis|jumat|jum'at|sabtu|minggu)(?=\s)/i, (m) => setDate(nextDow(DAYS.indexOf(m[1].toLowerCase().replace("'", ''))), m[1])) ||
    take(/\s(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?(?=\s)/, (m) => {
      const [dd, mm] = [Number(m[1]), Number(m[2])];
      if (!dd || dd > 31 || !mm || mm > 12) return '';
      let yy = m[3] ? Number(m[3]) : Number(t0.slice(0, 4));
      if (yy < 100) yy += 2000;
      let d = fixYear(`${yy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`);
      if (!m[3] && d < t0) d = `${yy + 1}${d.slice(4)}`; // 5/1 di bulan Desember → tahun depan
      return setDate(d, m[0].trim());
    });
  return { title: s.replace(/\s+/g, ' ').trim(), dueDate, projectId, clientId, assigneeId, tokens };
}

/* ---------- Simpan ---------- */

function requireMe() {
  const m = me();
  if (!m) throw new Error('Akun Anda belum terdaftar sebagai user — hubungi admin');
  if (viewingOther()) throw new Error('To-do pribadi tidak bisa diubah saat "lihat sebagai" user lain');
  if (!available()) throw new Error('Tabel to-do belum ada. Admin perlu menjalankan migrasi 025 (Pengaturan → Data, Backup & Database → Database).');
  return m;
}

/** Client to-do: dari project bila ada, selain itu client yang dipilih. */
const clientFor = (projectId, clientId) => (projectId ? projects.get(projectId)?.clientId || clientId || '' : clientId || '');

const checkAssignee = (id) => {
  if (!id) return '';
  const mem = store.get('members', id);
  if (!mem || mem.active === false) throw new Error('Penerima to-do tidak ditemukan / tidak aktif');
  return id === me()?.id ? '' : id;
};

export async function add({ title, dueDate = '', projectId = '', clientId = '', activityId = '', assigneeId = '' }) {
  const m = requireMe();
  title = String(title || '').trim();
  if (!title) throw new Error('Tulis to-do-nya dulu');
  const to = checkAssignee(assigneeId);
  const row = await store.add('todos', { memberId: m.id, assigneeId: to, title, dueDate: dueDate || '', projectId: projectId || '', clientId: clientFor(projectId, clientId), activityId: activityId || '', pinned: false, doneAt: '', seenAt: '', fuKey: '', snoozeUntil: '' });
  if (to && !assignAvailable()) throw new Error('To-do tersimpan untuk Anda, tapi belum bisa di-assign: admin perlu menjalankan migrasi 030');
  return row;
}

/** Kolom yang boleh diubah penerima (bukan pembuat). */
const ASSIGNEE_FIELDS = ['doneAt', 'dueDate', 'seenAt'];

export async function update(id, patch) {
  requireMe();
  const cur = store.get('todos', id);
  if (cur && !isOwner(cur)) {
    if (!isFromOther(cur)) throw new Error('To-do ini milik user lain');
    if (Object.keys(patch).some((k) => !ASSIGNEE_FIELDS.includes(k))) throw new Error('To-do dari rekan hanya bisa dicentang selesai atau dipindah tanggalnya — ubah lainnya oleh pembuatnya');
  }
  const data = { ...patch };
  if ('assigneeId' in data) data.assigneeId = checkAssignee(data.assigneeId);
  if ('assigneeId' in data && data.assigneeId !== cur?.assigneeId) data.seenAt = '';
  if ('title' in data) {
    data.title = String(data.title || '').trim();
    if (!data.title) throw new Error('To-do tidak boleh kosong');
  }
  if ('pinned' in data) data.pinned = Boolean(data.pinned);
  if ('projectId' in data || 'clientId' in data) {
    const pid = 'projectId' in data ? data.projectId : cur?.projectId;
    data.clientId = clientFor(pid, 'clientId' in data ? data.clientId : cur?.clientId);
  }
  return store.update('todos', id, data);
}

/** Centang / batal centang. Batal centang to-do yang selesai lewat activity → lepas kaitannya. */
export function toggle(t) {
  if (isDone(t)) return update(t.id, t.doneAt ? { doneAt: '' } : { activityId: '' });
  const at = new Date().toISOString();
  return update(t.id, isFromOther(t) && !t.seenAt ? { doneAt: at, seenAt: at } : { doneAt: at });
}

export function remove(id) {
  const t = store.get('todos', id);
  if (t && !isOwner(t)) throw new Error('To-do hanya bisa dihapus oleh pembuatnya');
  return store.remove('todos', id);
}

/** Pindah ke hari kerja berikutnya. */
export const postpone = (t) => update(t.id, { dueDate: nextWorkday(addDays(today(), 1)) });

/* ---------- Penanda "Sudah di-follow up" ---------- */

const fuKeyOf = (item) => `${item.kind}:${item.id}`;
const marks = () => mine().filter((t) => t.fuKey);
const markOf = (item) => marks().find((t) => t.fuKey === fuKeyOf(item));

/** Item follow up disembunyikan? (sudah di-FU & belum lewat tanggal, dan tidak jadi lebih mendesak) */
export function snoozed(item) {
  const m = markOf(item);
  if (!m || !m.snoozeUntil || m.snoozeUntil <= today()) return false;
  return !(Number.isFinite(Number(m.fuSeverity)) && m.fuSeverity !== '' && item.severity < Number(m.fuSeverity));
}

/** Tandai sudah di-FU: sembunyikan sampai `days` hari kerja. Return tanggal muncul lagi. */
export async function markFollowedUp(item, days) {
  const m = requireMe();
  const until = addWorkdays(today(), days);
  const data = { fuKey: fuKeyOf(item), fuSeverity: item.severity, snoozeUntil: until, title: item.code || '', memberId: m.id, pinned: false };
  const ex = markOf(item);
  if (ex) await store.update('todos', ex.id, data);
  else await store.add('todos', { ...data, dueDate: '', projectId: item.kind === 'project' ? item.id : '', clientId: '', activityId: '', doneAt: '' });
  return until;
}

/** Tampilkan lagi item yang disembunyikan. */
export async function unmark(item) {
  const ex = markOf(item);
  if (ex) await store.remove('todos', ex.id);
}

/** Bersihkan penanda yang sudah kedaluwarsa (agar tabel tidak menumpuk). */
export function cleanup() {
  const old = marks().filter((t) => t.snoozeUntil && t.snoozeUntil < addDays(today(), -30));
  if (old.length) store.bulkRemove('todos', old.map((t) => t.id)).catch(() => {});
}
