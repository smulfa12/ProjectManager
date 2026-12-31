/**
 * Shell — kerangka aplikasi: sidebar menu, info user, tombol logout,
 * dan penanda menu aktif. Menu Setting hanya tampil untuk admin.
 */
import * as auth from '../service/auth.service.js';
import * as store from '../service/store.service.js';
import { esc, confirmDialog, toast } from '../service/ui.service.js';
import * as leaves from '../service/leave.service.js';
import { dateLabel } from '../service/format.service.js';
import { navigate } from '../service/router.service.js';
import { APP_VERSION } from '../service/version.service.js';
import * as inapp from '../service/inapp-reminder.service.js';
import { openReminderPopup } from './shared/reminder-popup.js';
import * as dbcheck from '../service/dbcheck.service.js';
import { openSearch, bindSearchShortcut } from './shared/global-search.js';
import * as notify from '../service/notify.service.js';
import { openNotifySettings } from './shared/notify-settings.js';
import * as backup from '../service/backup.service.js';
import * as kpi from '../service/kpi.service.js';

export const MENU = [
  { path: '/', section: 'dashboard', icon: '📊', label: 'Dashboard', group: 'Utama', alias: ['workload'] },
  { path: '/calendar', section: 'calendar', icon: '📆', label: 'Kalender', group: 'Utama', alias: ['cuti', 'libur', 'leave'] },
  { path: '/project', section: 'project', icon: '📁', label: 'Project', group: 'Project', alias: ['inquiry', 'list project', 'filter'] },
  { path: '/activity', section: 'activity', icon: '🗓️', label: 'Activity', group: 'Project', alias: ['gantt', 'kanban', 'member'] },
  { path: '/meeting', section: 'meeting', icon: '📝', label: 'Weekly Meeting', group: 'Project' },
  { path: '/object', section: 'object', icon: '🧩', label: 'Versioning Object', group: 'Project' },
  { path: '/client', section: 'client', icon: '🏦', label: 'Client', group: 'Client', alias: ['monitoring client', 'maintenance', 'kontrak'] },
  { path: '/attention', section: 'attention', icon: '⚠️', label: 'Need Attention', group: 'Client' },
  { path: '/kpi', section: 'kpi', icon: '⭐', label: 'Penilaian KPI', group: 'Laporan', kpi: true, alias: ['kpi', 'penilaian', 'peer review', 'nilai rekan'] },
  { path: '/report', section: 'report', icon: '📑', label: 'Laporan', group: 'Laporan', alias: ['history trend', 'tren', 'analitik', 'utilisasi', 'excel', 'ppt'] },
  { path: '/settings', section: 'settings', icon: '⚙️', label: 'Pengaturan', admin: true, group: 'Admin', alias: ['setting', 'sla', 'sdlc', 'reminder', 'backup', 'user', 'harga'] },
];

/** Menu boleh tampil / dibuka? Setting: admin. Penilaian KPI: admin + user yang dicentang "Menu KPI". */
export const menuAllowed = (m) => (!m?.admin || auth.isAdmin()) && (!m?.kpi || kpi.canUseMenu());

/** Halaman tanpa menu: login & buat password baru. */
const isAuthPath = (path) => path === '/login' || path === '/reset-password';

export function canOpen(path) {
  return menuAllowed(MENU.find((m) => m.path !== '/' && (path === m.path || path.startsWith(m.path + '/'))));
}

function renderUser() {
  const box = document.querySelector('[data-user]');
  if (!box) return;
  const user = auth.currentUser();
  const me = auth.currentMember();
  box.innerHTML = user
    ? `
      <div class="userbox__top">
        <div class="userbox__name">${esc(me?.name || user.email)}</div>
        ${me ? bell() : ''}
      </div>
      <div class="userbox__role">${esc(auth.roleLabel())}${store.mode() === 'local' ? ' · Mode lokal' : ''} <span class="userbox__version" title="Versi aplikasi">${APP_VERSION}</span></div>
      <div class="userbox__actions">
        <button class="btn btn--sm btn--ghost-dark" data-notify-set title="Notifikasi browser">${notify.active() ? '🔔' : '🔕'} Notifikasi</button>
        ${store.mode() === 'cloud' ? '<button class="btn btn--sm btn--ghost-dark" data-logout>Keluar</button>' : ''}
      </div>`
    : '';
  box.querySelector('[data-notify-set]')?.addEventListener('click', () => openNotifySettings(renderUser));
  box.querySelector('[data-bell]')?.addEventListener('click', () => openReminderPopup({ onChange: renderUser }));
  box.querySelector('[data-logout]')?.addEventListener('click', async () => {
    if (!(await confirmDialog('Keluar dari aplikasi?', { okText: 'Keluar' }))) return;
    await auth.logout();
    navigate('/login');
  });
}

/** Lonceng reminder: angka = target hari ini + terlambat (merah bila belum dibaca hari ini). */
function bell() {
  const n = inapp.count();
  const unread = (n > 0 && !inapp.readToday()) || inapp.newTodos().length > 0;
  return `<button class="bell ${unread ? 'bell--unread' : ''}" data-bell title="Reminder hari ini" aria-label="Reminder hari ini">🔔${n ? `<span class="bell__count">${n}</span>` : ''}</button>`;
}

/** Pop-up reminder otomatis sekali sehari (setelah halaman tampil). */
function autoReminder(path) {
  if (isAuthPath(path) || !auth.currentUser() || !inapp.shouldAutoShow()) return;
  inapp.markShown();
  setTimeout(() => {
    if (!document.querySelector('.modal--open')) openReminderPopup({ onChange: renderUser });
  }, 600);
}

/** Banner saat admin memakai "Lihat sebagai" user lain. */
function renderViewAs() {
  let bar = document.querySelector('.viewas');
  const v = auth.viewAsMember();
  if (!v) return bar?.remove();
  if (!bar) {
    bar = document.createElement('div');
    bar.className = 'viewas';
    document.querySelector('.main').prepend(bar);
  }
  const names = auth.allowedClientIds().map((id) => store.get('clients', id)?.code).filter(Boolean);
  bar.innerHTML = `👁 Melihat sebagai <b>${esc(v.name)}</b> (${esc(auth.roleLabel())}) — data dibatasi client:
    <b>${v.role === 'admin' ? 'semua' : esc(names.join(', ') || 'tidak ada')}</b>
    <button class="btn btn--sm btn--ghost" data-exit-viewas>Kembali ke akun saya</button>`;
  bar.querySelector('[data-exit-viewas]').onclick = () => {
    auth.setViewAs(null);
    location.hash = '#/settings?tab=users';
    highlightNav('/settings');
  };
}

/** Pasang sidebar sekali di awal. */
const BOTTOM = [
  { path: '/', section: 'dashboard', icon: '📊', label: 'Dashboard' },
  { path: '/project', section: 'project', icon: '📁', label: 'Project' },
  { path: '/activity', section: 'activity', icon: '🗓️', label: 'Activity' },
  { path: '/calendar', section: 'calendar', icon: '📆', label: 'Kalender' },
  { search: true },
];

/** Tabel .table--stack tampil sebagai kartu di HP: label tiap sel diisi dari judul kolom. */
function labelStackTables() {
  const app = document.getElementById('app');
  if (!app) return;
  let pending = false;
  const run = () => {
    pending = false;
    app.querySelectorAll('table.table--stack').forEach((t) => {
      const heads = [...t.querySelectorAll('thead th')].map((th) => th.textContent.trim());
      t.querySelectorAll('tbody tr').forEach((tr) => {
        if (tr.dataset.labeled === String(heads.length)) return;
        let i = 0;
        [...tr.children].forEach((td) => {
          if (!td.hasAttribute('data-label')) td.setAttribute('data-label', heads[i] || '');
          i += Number(td.getAttribute('colspan')) || 1;
        });
        tr.dataset.labeled = String(heads.length);
      });
    });
  };
  new MutationObserver(() => {
    if (!pending) ((pending = true), requestAnimationFrame(run));
  }).observe(app, { childList: true, subtree: true });
}

export function setupShell() {
  const nav = document.querySelector('[data-nav]');
  // menu dikelompokkan: judul kelompok + item
  const canSearch = () => Boolean(auth.currentUser()) && !document.body.classList.contains('auth-page');
  nav.insertAdjacentHTML('beforebegin', '<button type="button" class="nav-search" data-gsearch><span>🔍 Cari…</span><kbd>Ctrl K</kbd></button>');
  document.querySelector('[data-gsearch]').addEventListener('click', () => (document.body.classList.remove('nav-open'), openSearch(MENU)));
  document.querySelector('.topbar')?.insertAdjacentHTML('beforeend', '<button class="btn btn--icon btn--ghost topbar__search" data-gsearch-top aria-label="Cari">🔍</button>');
  document.querySelector('[data-gsearch-top]')?.addEventListener('click', () => openSearch(MENU));
  bindSearchShortcut(MENU, canSearch);
  // navigasi bawah (HP)
  document.body.insertAdjacentHTML(
    'beforeend',
    `<nav class="bottom-nav" data-bottom-nav aria-label="Navigasi cepat">${BOTTOM.map((b) => (b.path ? `<a href="#${b.path}" data-bn="${b.section}"><span>${b.icon}</span>${b.label}</a>` : `<button type="button" data-bn-search><span>🔍</span>Cari</button>`)).join('')}</nav>`
  );
  document.querySelector('[data-bn-search]').addEventListener('click', () => openSearch(MENU));
  labelStackTables();
  // cuti baru dari rekan (realtime) → toast / notifikasi browser tanpa harus pindah halaman
  store.onChange((evt) => evt.remote && evt.key === 'leaves' && !evt.deleted && leaveNotice((location.hash.slice(1) || '/').split('?')[0]));
  // to-do di-assign / dilihat → angka lonceng ikut diperbarui
  store.onChange((evt) => evt.key === 'todos' && renderUser());
  nav.innerHTML = MENU.map((m, i) => `${m.group !== MENU[i - 1]?.group ? `<div class="nav__group" data-group="${m.group}">${m.group}</div>` : ''}<a href="#${m.path}" data-section="${m.section}" data-in="${m.group}"><span class="nav__icon">${m.icon}</span><span>${m.label}</span></a>`).join('');
  document.querySelector('[data-menu-toggle]')?.addEventListener('click', () => document.body.classList.toggle('nav-open'));
  document.querySelector('[data-nav-backdrop]')?.addEventListener('click', () => document.body.classList.remove('nav-open'));
}

/** Tandai menu aktif & sesuaikan dengan role user. Dipanggil setiap pindah halaman. */
export function highlightNav(path) {
  document.body.classList.toggle('auth-page', isAuthPath(path));
  document.body.classList.remove('nav-open');
  const active = MENU.find((m) => m.path !== '/' && (path === m.path || path.startsWith(m.path + '/')))?.section || 'dashboard';
  document.querySelectorAll('[data-nav] a').forEach((a) => {
    const item = MENU.find((m) => m.section === a.dataset.section);
    a.classList.toggle('on', a.dataset.section === active);
    a.classList.toggle('hidden', !menuAllowed(item));
  });
  // sembunyikan judul kelompok bila semua menunya tersembunyi (mis. Pengaturan untuk non-admin)
  document.querySelectorAll('[data-nav] [data-group]').forEach((g) => {
    g.classList.toggle('hidden', !document.querySelector(`[data-nav] a[data-in="${g.dataset.group}"]:not(.hidden)`));
  });
  document.querySelectorAll('[data-bn]').forEach((a) => a.classList.toggle('on', a.dataset.bn === active));
  if (path !== '/login' && auth.currentUser()) notify.start();
  renderUser();
  renderViewAs();
  autoReminder(path);
  leaveNotice(path);
  adminNotice(path);
}

/** Admin: sekali per sesi — migrasi database belum dijalankan & backup lebih dari 7 hari. */
let adminChecked = false;
function adminNotice(path) {
  if (adminChecked || isAuthPath(path) || !auth.currentUser() || !auth.isAdmin() || auth.viewAsMember() || store.mode() !== 'cloud') return;
  adminChecked = true;
  setTimeout(async () => {
    const miss = await dbcheck.pending().catch(() => []);
    if (miss.length) return toast(`🩺 ${miss.length} migrasi database belum dijalankan (${miss.join(', ')}) — lihat Pengaturan → Data, Backup & Database → Database`, 'error');
    const l = backup.last();
    const days = l ? Math.floor((Date.now() - new Date(l.at)) / 86400000) : Infinity;
    if (days > 7) toast(`💾 ${l ? `Backup terakhir ${days} hari lalu` : 'Belum pernah backup data'} — Pengaturan → Data, Backup & Database`);
  }, 6500);
}

/** Notifikasi cuti baru rekan terkait (satu tim / client / project), sekali per cuti per browser. */
function leaveNotice(path) {
  if (isAuthPath(path) || !auth.currentUser() || auth.viewAsMember()) return;
  const fresh = leaves.takeNew(auth.currentMember());
  fresh.slice(0, 3).forEach((l, i) => {
    const t = leaves.typeOf(l.type);
    const name = store.get('members', l.memberId)?.name || '?';
    const backup = l.backupId ? ` · backup ${store.get('members', l.backupId)?.name || ''}` : '';
    const text = `${t.icon} ${name} ${t.key.toLowerCase()} ${l.fromDate === l.toDate ? dateLabel(l.fromDate) : `${dateLabel(l.fromDate)} – ${dateLabel(l.toDate)}`}${backup}`;
    setTimeout(() => (document.visibilityState === 'visible' ? toast(text) : notify.notify({ cat: 'leave', title: text, href: '/calendar?tab=cuti', tag: `leave-${l.id}` })), 400 + i * 1800);
  });
  if (fresh.length > 3) setTimeout(() => toast(`🌴 +${fresh.length - 3} jadwal cuti rekan lainnya — lihat menu Kalender → Daftar Cuti`), 400 + 3 * 1800);
}
