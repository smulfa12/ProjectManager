/**
 * Reminder di Aplikasi — pengganti email (100% Supabase, tanpa layanan luar).
 *
 *  - Saat user membuka aplikasi: pop-up "Reminder hari ini" sekali per hari, isinya
 *    target hari ini, activity terlambat & sedang dikerjakan (Backlog tidak termasuk).
 *  - "Sudah dibaca" dicatat di tabel pm_reminder_logs (source 'app', status 'read')
 *    → admin bisa melihat siapa yang sudah membaca di menu Reminder → Log.
 */
import * as store from './store.service.js';
import * as auth from './auth.service.js';
import * as reminder from './reminder.service.js';
import * as todos from './todo.service.js';
import { today, toISODate } from './format.service.js';

const SESSION_KEY = 'pm.reminder.shown';

/** Isi reminder user yang login (null bila belum terdaftar sebagai member). */
export function mine() {
  const me = auth.currentMember();
  return me ? reminder.forMember(me, today()) : null;
}

/** To-do baru dari rekan yang belum dilihat. */
export const newTodos = () => (todos.available() && !auth.viewAsMember() ? todos.newAssigned() : []);

/** Jumlah untuk badge lonceng: target hari ini + terlambat + to-do baru dari rekan. */
export function count() {
  const r = mine();
  return r ? r.today.length + r.overdue.length + newTodos().length : 0;
}

/** Sudah ditandai dibaca hari ini? */
export function readToday() {
  const me = auth.currentMember();
  if (!me) return true;
  const t = today();
  return Boolean(store.find('reminderLogs', (l) => l.memberId === me.id && l.source === 'app' && l.status === 'read' && toISODate(new Date(l.createdAt)) === t));
}

/** Tampilkan otomatis? Sekali per sesi browser, belum dibaca hari ini, ada isinya, bukan mode "Lihat sebagai". */
export function shouldAutoShow() {
  if (auth.viewAsMember()) return false;
  try {
    if (sessionStorage.getItem(SESSION_KEY) === today()) return false;
  } catch { /* abaikan */ }
  const r = mine();
  return Boolean(r && ((!r.empty && !readToday()) || newTodos().length));
}

export function markShown() {
  try {
    sessionStorage.setItem(SESSION_KEY, today());
  } catch { /* abaikan */ }
}

/** Catat "sudah dibaca" (sekali per hari). */
export async function markRead() {
  const me = auth.currentMember();
  const r = mine();
  if (!me || !r || readToday() || auth.viewAsMember()) return;
  await store.add('reminderLogs', {
    memberId: me.id,
    email: me.email || auth.currentUser()?.email || '',
    subject: `Reminder aplikasi ${r.date}`,
    status: 'read',
    detail: `${r.today.length} target hari ini, ${r.overdue.length} terlambat, ${r.progress.length} sedang dikerjakan`,
    source: 'app',
  });
}
