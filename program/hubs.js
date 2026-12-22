/**
 * Menu gabungan: beberapa halaman lama tampil sebagai tab di satu menu,
 * plus pengalihan alamat lama (bookmark / link email) ke tempat barunya.
 */
import { hub, redirect } from './shared/hub.js';
import calendarPage from './calendar/calendar.js';
import leavePage from './leave/leave.js';
import projectList from './project/project-list.js';
import inquiry from './inquiry/inquiry.js';
import report from './report/report.js';
import trend from './trend/trend.js';

export const calendarHub = hub({
  path: '/calendar',
  title: 'Kalender',
  icon: '📆',
  subtitle: 'Libur nasional, cuti, UAT, target & hold project — klik tanggal untuk melihat daftarnya',
  items: [
    { key: 'kalender', label: '📆 Kalender', mod: calendarPage },
    { key: 'cuti', label: '🌴 Daftar Cuti', mod: leavePage },
  ],
});

export const projectHub = hub({
  path: '/project',
  title: 'Project',
  icon: '📁',
  subtitle: 'Data project, timeline, member assignment & history update',
  param: 'mode',
  style: 'seg',
  items: [
    { key: 'list', label: '📁 Daftar', mod: projectList },
    { key: 'advanced', label: '🔎 Filter lanjutan', mod: inquiry },
  ],
});

const ANALYTICS = ['util', 'sla', 'estimate'];
export const reportHub = hub({
  path: '/report',
  title: 'Laporan',
  icon: '📑',
  subtitle: 'Unduh laporan Excel & PPT, laporan aktivitas, tren tiket & analitik tim',
  items: [
    { key: 'excel', label: '📑 Unduh (Excel & PPT)', mod: report, params: (p) => ({ ...p, tab: 'excel', embedded: true }) },
    { key: 'aktivitas', label: '🧾 Aktivitas', mod: report, params: (p) => ({ ...p, tab: 'aktivitas', embedded: true }) },
    { key: 'tren', label: '📈 Tren', mod: trend, params: () => ({ only: 'closed', url: () => '#/report?tab=tren' }) },
    { key: 'analitik', label: '🧑‍💻 Analitik', mod: trend, params: (p) => ({ only: ANALYTICS.join(','), pills: true, tab: p.a, url: (t) => `#/report?tab=analitik&a=${t}` }) },
  ],
});

export const redirects = [
  redirect('/leave', '/calendar?tab=cuti'),
  redirect('/inquiry', '/project?mode=advanced'),
  redirect('/trend', '/report', (p) => (ANALYTICS.includes(p.tab) ? { tab: 'analitik', a: p.tab } : { tab: 'tren' })),
  redirect('/sla', '/settings?tab=sla'),
  redirect('/sdlc', '/settings?tab=sdlc'),
  redirect('/reminder', '/settings?tab=reminder&sub=daily'),
  redirect('/my-report', '/report?tab=aktivitas', () => ({})),
];
