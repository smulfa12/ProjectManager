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
// 1. Dashboard Workload
import dashboard from './program/dashboard/dashboard.js';
// 2. Inquiry Project
import inquiry from './program/inquiry/inquiry.js';
// 3. List Project (Data Project, Timeline, Member Assignment, History)
import projectList from './program/project/project-list.js';
import projectDetail from './program/project/project-detail.js';
// Weekly Meeting (isi history cepat)
import meeting from './program/meeting/meeting.js';
// 4. List Activity Member (Gantt & Kanban)
import activityBoard from './program/activity/activity-board.js';
// 5. Monitoring Client (price & free mandays)
import clientMonitoring from './program/client/client-monitoring.js';
import clientDetail from './program/client/client-detail.js';
// Need Attention per client
import attentionPage from './program/attention/attention.js';
import objectPage from './program/object/object.js';
import leavePage from './program/leave/leave.js';
import calendarPage from './program/calendar/calendar.js';
// Setting SLA per client (PRL)
import slaSetting from './program/sla/sla-setting.js';
// Setting SDLC (step CR & PRL)
import sdlcSetting from './program/sdlc/sdlc-setting.js';
// History Trend (grafik close per tahun)
import trend from './program/trend/trend.js';
// Laporan Excel
import report from './program/report/report.js';
// 6. Reminder email
import reminder from './program/reminder/reminder.js';
// 7. Setting
import settings from './program/settings/settings.js';

// alamat lama menu Laporan Aktivitas → tab di menu Laporan
const oldActivityReport = { path: '/my-report', title: 'Laporan', render: () => location.replace('#/report?tab=aktivitas') };

const MODULES = [login, dashboard, inquiry, projectList, projectDetail, meeting, activityBoard, clientMonitoring, clientDetail, attentionPage, objectPage, leavePage, calendarPage, slaSetting, sdlcSetting, trend, report, oldActivityReport, reminder, settings];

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
