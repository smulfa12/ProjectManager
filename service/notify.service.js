/**
 * Notifikasi browser (Notification API).
 *
 * Muncul selama aplikasi terbuka di salah satu tab, termasuk saat tab di belakang / jendela
 * diminimalkan. Bila tab sedang dilihat cukup toast. Saat browser ditutup, pengingat tetap
 * lewat email harian (Edge Function daily-reminder).
 *
 * Pilihan disimpan per browser (localStorage), karena izin notifikasi juga per browser.
 */
import * as store from './store.service.js';
import * as auth from './auth.service.js';
import * as master from './master.service.js';
import * as sla from './sla.service.js';
import { toast } from './ui.service.js';

const KEY = 'pm.notify';
const SEEN_KEY = 'pm.notify.seen';

export const CATEGORIES = [
  { key: 'assign', icon: '🗓️', label: 'Activity / to-do baru untuk saya' },
  { key: 'status', icon: '📁', label: 'Status project saya berubah' },
  { key: 'attention', icon: '⚠️', label: 'Need Attention baru di client saya' },
  { key: 'sla', icon: '⏱️', label: 'Tiket PRL mendekati / lewat SLA (sisa ≤ 2 jam)' },
  { key: 'leave', icon: '🌴', label: 'Rekan terkait mengajukan cuti' },
];

const read = (k, fb) => {
  try {
    return JSON.parse(localStorage.getItem(k)) ?? fb;
  } catch {
    return fb;
  }
};
const write = (k, v) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch { /* abaikan */ }
};

export const supported = () => typeof window !== 'undefined' && 'Notification' in window;
export const permission = () => (supported() ? Notification.permission : 'unsupported');
export function prefs() {
  const p = read(KEY, {});
  return { enabled: Boolean(p.enabled), ...Object.fromEntries(CATEGORIES.map((c) => [c.key, p[c.key] !== false])) };
}
export const savePrefs = (p) => write(KEY, p);
export const active = () => prefs().enabled && permission() === 'granted';

/** Service worker kecil (sw.js) — dibutuhkan Chrome Android untuk menampilkan notifikasi. */
let swReg = null;
export async function registerWorker() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return null;
  try {
    swReg = await navigator.serviceWorker.register('sw.js');
    navigator.serviceWorker.addEventListener('message', (e) => {
      if (e.data?.type === 'open' && e.data.href) location.hash = e.data.href;
    });
  } catch (err) {
    console.warn('Service worker tidak terpasang', err);
  }
  return swReg;
}

/** Minta izin & aktifkan. */
export async function enable() {
  if (!supported()) throw new Error('Browser ini tidak mendukung notifikasi');
  const res = await Notification.requestPermission();
  if (res !== 'granted') throw new Error(res === 'denied' ? 'Izin notifikasi diblokir — buka pengaturan situs di browser (ikon gembok di address bar) lalu izinkan Notifikasi' : 'Izin notifikasi belum diberikan');
  savePrefs({ ...prefs(), enabled: true });
  await registerWorker();
  return true;
}
export const disable = () => savePrefs({ ...prefs(), enabled: false });

/**
 * Tampilkan notifikasi. Tab sedang dilihat → toast; tab di belakang → notifikasi browser.
 * tag = id unik supaya notifikasi yang sama tidak menumpuk.
 */
export async function notify({ cat, title, body = '', href = '', tag = '', force = false }) {
  const p = prefs();
  if (cat && !p[cat]) return false;
  if (!force && document.visibilityState === 'visible') {
    toast(`${title}${body ? ` — ${body}` : ''}`);
    return true;
  }
  if (!active()) return false;
  const opts = { body, tag: tag || undefined, icon: 'style/assets/icon.svg', badge: 'style/assets/icon.svg', data: { href } };
  try {
    const reg = swReg || (await navigator.serviceWorker?.getRegistration?.());
    if (reg) {
      await reg.showNotification(title, opts);
      return true;
    }
    const n = new Notification(title, opts);
    n.onclick = () => {
      window.focus();
      if (href) location.hash = href;
      n.close();
    };
    return true;
  } catch (err) {
    console.warn('Notifikasi gagal', err);
    return false;
  }
}

/** Tes dari halaman pengaturan. */
export const test = () => notify({ title: '🔔 Notifikasi aktif', body: 'Contoh notifikasi Project Manager', tag: 'pm-test', force: true });

/* ---------- Pemicu ---------- */

const code = (p) => p?.jiraNo || p?.code || '';
const clientCode = (id) => store.get('clients', id)?.code || '';
const myClient = (me, clientId) => !me || me.role === 'admin' || (me.clientIds || []).includes(clientId);
const isMine = (me, p) => Boolean(me && p && ((p.members || []).some((m) => (m.memberId || m) === me.id) || (p.picMlpt && p.picMlpt === me.name)));

function onRemote(evt) {
  if (!evt.remote || !evt.key || evt.deleted || !evt.row) return;
  const me = auth.currentMember();
  if (!me || auth.viewAsMember()) return;
  const r = evt.row;
  const b = evt.before;
  if (evt.key === 'activities' && r.memberId === me.id && b?.memberId !== me.id && r.status !== 'done') {
    const p = r.projectId ? store.get('projects', r.projectId) : null;
    notify({ cat: 'assign', title: '🗓️ Activity baru untuk Anda', body: `${r.title}${p ? ` · ${clientCode(p.clientId)} ${code(p)}` : ''}`, href: '/activity?member=' + me.id, tag: `act-${r.id}` });
  }
  if (evt.key === 'todos' && r.assigneeId === me.id && b?.assigneeId !== me.id && r.memberId !== me.id && !r.doneAt) {
    notify({ cat: 'assign', title: `✋ To-do dari ${store.get('members', r.memberId)?.name || 'rekan'}`, body: `${r.title}${r.dueDate ? ` · ${r.dueDate.split('-').reverse().join('/')}` : ''}`, href: '/', tag: `todo-${r.id}` });
  }
  if (evt.key === 'projects' && b && b.status !== r.status && isMine(me, r)) {
    notify({ cat: 'status', title: `📁 ${clientCode(r.clientId)} ${code(r)}: ${r.status}`, body: `${r.title} (sebelumnya ${b.status || '-'})`, href: `/project/detail?id=${r.id}`, tag: `st-${r.id}` });
  }
  if (evt.key === 'attention' && !b && myClient(me, r.clientId)) {
    notify({ cat: 'attention', title: `⚠️ Need Attention baru · ${clientCode(r.clientId)}`, body: r.title, href: '/attention', tag: `att-${r.id}` });
  }
}

/** Cek SLA tiap 5 menit: sisa ≤ 2 jam atau sudah lewat, sekali per tiket per tahap. */
function checkSla() {
  const me = auth.currentMember();
  if (!active() || !prefs().sla || auth.viewAsMember()) return;
  const seen = new Set(read(SEEN_KEY, []));
  const now = Date.now();
  const due = [];
  store.all('projects').forEach((p) => {
    if (!sla.applies(p) || master.isClosed(p.status) || !auth.canClient(p.clientId)) return;
    if (me && me.role !== 'admin' && me.role !== 'pm' && !isMine(me, p) && !myClient(me, p.clientId)) return;
    [['temp', p.slaTempDue, p.tempDoneAt, 'solusi sementara'], ['perm', p.slaPermDue, p.permDoneAt, 'solusi permanen']].forEach(([k, due, done, label]) => {
      if (!due || done) return;
      const left = (new Date(due) - now) / 3600000;
      const stage = left <= 0 ? 'late' : left <= 2 ? 'soon' : '';
      const id = `${p.id}:${k}:${stage}`;
      if (!stage || seen.has(id)) return;
      seen.add(id);
      due.push({ cat: 'sla', force: true, title: stage === 'late' ? `⏱️ Lewat SLA ${label}` : `⏱️ SLA ${label} sisa ${Math.max(1, Math.round(left * 60))} menit`, body: `${clientCode(p.clientId)} ${code(p)} — ${p.title}`, href: `/project/detail?id=${p.id}`, tag: `sla-${p.id}-${k}` });
    });
  });
  if (!due.length) return;
  write(SEEN_KEY, [...seen].slice(-500));
  // maksimal 3 notifikasi per cek, sisanya diringkas (mis. saat pertama login banyak tiket sudah lewat SLA)
  due.slice(0, 3).forEach((n) => notify(n));
  if (due.length > 3) notify({ cat: 'sla', force: true, title: `⏱️ +${due.length - 3} tiket PRL lain mendekati / lewat SLA`, body: 'Lihat Dashboard / Laporan SLA', href: '/', tag: 'sla-more' });
}

let started = false;
/** Pasang pemicu (sekali, setelah login). */
export function start() {
  if (started) return;
  started = true;
  store.onChange(onRemote);
  if (active()) registerWorker();
  setTimeout(checkSla, 15000);
  setInterval(checkSla, 5 * 60 * 1000);
}
