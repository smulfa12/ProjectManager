/**
 * ============================================================
 *  Project Manager — Main App
 *  File ini HANYA mendaftarkan & memanggil modul menu.
 *  Logika data ada di /service, tampilan menu ada di /program,
 *  dan desain ada di /style.
 * ============================================================
 */
import { fixYear } from './service/format.service.js';
import { createRouter } from './service/router.service.js';
import { initAuth, needsLogin } from './service/auth.service.js';
import { isUserBusy } from './service/ui.service.js';
import { setupShell, highlightNav, canOpen } from './program/shell.js';
import { autoCombo } from './service/combo.service.js';

// Login
import login from './program/login.js';
import dashboard from './program/dashboard/dashboard.js';
import projectDetail from './program/project/project-detail.js';
import meeting from './program/meeting/meeting.js';
import activityBoard from './program/activity/activity-board.js';
import clientMonitoring from './program/client/client-monitoring.js';
import clientDetail from './program/client/client-detail.js';
import attentionPage from './program/attention/attention.js';
import objectPage from './program/object/object.js';
import settings from './program/settings/settings.js';
import kpiPage from './program/kpi/kpi.js';
// Menu gabungan (Kalender + Cuti, Project + Inquiry, Laporan + Tren) & alamat lama
import { calendarHub, projectHub, reportHub, redirects } from './program/hubs.js';

const MODULES = [login, dashboard, projectHub, projectDetail, meeting, activityBoard, clientMonitoring, clientDetail, attentionPage, objectPage, calendarHub, reportHub, kpiPage, settings, ...redirects];

setupShell();
// dropdown dengan banyak pilihan (project/No Jira, client, member, …) bisa dicari di semua menu
autoCombo(document.body);

// Input tanggal: tahun diketik 2 digit ("26" → 0026) otomatis jadi 2026 saat kolom ditinggalkan
document.addEventListener('focusout', (e) => {
  const el = e.target;
  if (!(el instanceof HTMLInputElement) || el.type !== 'date' || !/^00\d{2}-/.test(el.value)) return;
  el.value = fixYear(el.value);
  el.dispatchEvent(new Event('change', { bubbles: true }));
});

const router = createRouter({
  outlet: document.getElementById('app'),
  onNavigate: highlightNav,
  guard: (path) => {
    if (needsLogin()) return path === '/login' ? null : '/login';
    if (path === '/login') return '/';
    return canOpen(path) ? null : '/';
  },
});
MODULES.forEach((m) => router.register(m));

// Muat sesi & data (Supabase / lokal) lalu tampilkan halaman pertama
try {
  await initAuth({ onRemoteChange: (change) => router.refreshInBackground(isUserBusy, change) });
} catch (err) {
  console.error('Gagal memuat data', err);
}
document.body.classList.remove('booting');
router.start();
