/**
 * Master Service — data parameter yang bisa diubah admin di menu Setting:
 * tipe tiket, status project, modul, tim, biaya internal per mandays,
 * dan konfigurasi reminder email. Disimpan di tabel pm_settings (tanpa SQL tambahan).
 */
import * as store from './store.service.js';
import { setHolidaySource } from './format.service.js';

export const DEFAULTS = {
  'pm.types': ['CR', 'PRL', 'Change Request', 'Incident', 'Preventive Maintenance', 'Project', 'Enhancement', 'Support'],
  'pm.statuses': [
    { name: 'Open', tone: 'gray', closed: false },
    { name: 'On Progress', tone: 'blue', closed: false },
    { name: 'UAT', tone: 'purple', closed: false },
    { name: 'Pending', tone: 'amber', closed: false },
    { name: 'Done', tone: 'green', closed: true },
    { name: 'Cancel', tone: 'red', closed: true },
  ],
  'pm.modules': ['Core Banking', 'Mobile Banking', 'Internet Banking', 'Payment Gateway', 'Reporting', 'Middleware'],
  'pm.teams': ['Developer', 'QA', 'Business Analyst', 'Support'],
  'pm.frequencies': ['Bulanan', 'Triwulan', 'Semester', 'Tahunan'],
  // tipe tiket yang tidak perlu Mandays, Price TCV, Revenue, Gross Profit & BAST
  'pm.noCostTypes': ['PRL'],
  // prioritas tiket PRL (urut dari paling tinggi) & tipe yang memakai SLA
  'pm.prlPriorities': ['Critical', 'High', 'Medium', 'Low'],
  'pm.slaTypes': ['PRL'],
  // status yang boleh mengubah Target di Weekly Meeting
  'pm.targetStatuses': ['Requirement Gathering', 'Under Development', 'SIT In Progress'],
  'pm.finance': { costPerMandays: 1500000, codePrefix: 'PRJ' },
  // URL Jira diisi admin di Pengaturan → Master Data (tersimpan di database, bukan di kode yang publik)
  'pm.links': { jiraUrl: '' },
  'pm.reminder': { enabled: true, time: '07:30', cc: '', appUrl: '' },
  // alokasi default (jam/hari) activity tanpa Alokasi / Estimasi jam, per jenis — untuk %workload
  'pm.workload': { step: 8, project: 8, maintenance: 2, internal: 2, sla: 8 },
  // libur nasional & cuti bersama [{ date: 'YYYY-MM-DD', name }] — dilewati di hari kerja (workload, SDLC, SLA, hold)
  'pm.holidays': [],
};

export const get = (key) => store.setting(key, DEFAULTS[key]);
export const save = (key, value) => store.saveSetting(key, value);

export const types = () => get('pm.types');
export const statuses = () => get('pm.statuses');
export const statusNames = () => statuses().map((s) => s.name);
export const modules = () => get('pm.modules');
export const teams = () => get('pm.teams');
export const frequencies = () => get('pm.frequencies');
export const noCostTypes = () => get('pm.noCostTypes');
export const targetStatuses = () => get('pm.targetStatuses');
export const prlPriorities = () => get('pm.prlPriorities');
export const slaTypes = () => get('pm.slaTypes');
/** Tipe tiket yang memakai prioritas & SLA (default: PRL). */
export const usesSla = (type) => Boolean(type) && slaTypes().some((t) => t.toLowerCase() === String(type).toLowerCase());
/** Target boleh diubah di Weekly Meeting hanya untuk status ini. */
export const canSetTarget = (status) => targetStatuses().some((s) => s.toLowerCase() === String(status || '').toLowerCase());
/** Tipe tiket tanpa biaya & BAST (default: PRL). */
export const isNoCost = (type) => Boolean(type) && noCostTypes().some((t) => t.toLowerCase() === String(type).toLowerCase());
export const finance = () => ({ ...DEFAULTS['pm.finance'], ...get('pm.finance') });
export const links = () => ({ ...DEFAULTS['pm.links'], ...get('pm.links') });
export const holidays = () => get('pm.holidays') || [];
setHolidaySource(holidays);

const BULAN = ['januari', 'februari', 'maret', 'april', 'mei', 'juni', 'juli', 'agustus', 'september', 'oktober', 'november', 'desember'];
/**
 * Baca teks libur (satu baris satu tanggal) → [{ date, name }].
 * Format tanggal: 2027-01-01 · 01/01/2027 · 1 Januari 2027 (nama bulan boleh disingkat). Sisa baris = nama libur.
 * Rentang "24-26 Desember 2027 Cuti Bersama" dipecah per hari.
 */
export function parseHolidays(text) {
  const out = new Map();
  const pad = (n) => String(n).padStart(2, '0');
  const put = (y, m, d, name) => {
    const dt = new Date(y, m - 1, d);
    if (dt.getFullYear() !== +y || dt.getMonth() !== m - 1 || dt.getDate() !== +d) return false;
    out.set(`${y}-${pad(m)}-${pad(d)}`, name || 'Libur');
    return true;
  };
  const bad = [];
  String(text || '').split(/\r?\n/).forEach((raw) => {
    const line = raw.trim().replace(/\s+/g, ' ');
    if (!line) return;
    let m;
    const clean = (s) => s.replace(/^[\s:\-–|,]+/, '').trim();
    if ((m = line.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(.*)$/))) return put(+m[1], +m[2], +m[3], clean(m[4])) || bad.push(raw);
    if ((m = line.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{4})(.*)$/))) return put(+m[3], +m[2], +m[1], clean(m[4])) || bad.push(raw);
    if ((m = line.match(/^(?:\w+,\s*)?(\d{1,2})(?:\s*[-–]\s*(\d{1,2}))?\s+([a-zA-Z]+)\s+(\d{4})(.*)$/))) {
      const mon = BULAN.findIndex((b) => b.startsWith(m[3].toLowerCase().slice(0, 3)));
      if (mon < 0) return bad.push(raw);
      const from = +m[1], to = m[2] ? +m[2] : from;
      for (let d = from; d <= to; d++) put(+m[4], mon + 1, d, clean(m[5]));
      return;
    }
    bad.push(raw);
  });
  return { list: [...out].map(([date, name]) => ({ date, name })).sort((a, b) => a.date.localeCompare(b.date)), bad };
}
/** Libur bertanggal tetap (pasti tiap tahun). Libur keagamaan & cuti bersama ikut SKB tiap tahun — isi manual. */
export const fixedHolidays = (y) => [
  { date: `${y}-01-01`, name: 'Tahun Baru Masehi' },
  { date: `${y}-05-01`, name: 'Hari Buruh' },
  { date: `${y}-06-01`, name: 'Hari Lahir Pancasila' },
  { date: `${y}-08-17`, name: 'Hari Kemerdekaan RI' },
  { date: `${y}-12-25`, name: 'Hari Raya Natal' },
];

export const workloadDefaults = () => ({ ...DEFAULTS['pm.workload'], ...get('pm.workload') });
export const WORKLOAD_KINDS = [
  { key: 'step', label: 'Step SDLC (yang masuk workload)' },
  { key: 'project', label: 'Activity project (manual)' },
  { key: 'maintenance', label: 'Maintenance bank' },
  { key: 'internal', label: 'Internal' },
  { key: 'sla', label: 'Activity SLA PRL' },
];
export const reminder = () => ({ ...DEFAULTS['pm.reminder'], ...get('pm.reminder') });

export const statusOf = (name) => statuses().find((s) => s.name === name) || { name: name || '-', tone: 'gray', closed: false };
export const isClosed = (name) => statusOf(name).closed;

export const COST_TYPES = ['Cost', 'Free Mandays', 'Waived'];
/** Warna badge Cost/Free Mandays/Waived. */
export const costTone = (t) => ({ Cost: 'blue', 'Free Mandays': 'teal', Waived: 'amber' })[t] || 'gray';

export const ROLES = [
  { key: 'admin', label: 'Admin' },
  { key: 'pm', label: 'Project Manager' },
  { key: 'member', label: 'Member' },
];

export const ACTIVITY_STATUS = [
  { key: 'backlog', label: 'Backlog', tone: 'gray' },
  { key: 'todo', label: 'To Do', tone: 'teal' },
  { key: 'progress', label: 'In Progress', tone: 'blue' },
  { key: 'review', label: 'Review', tone: 'purple' },
  { key: 'done', label: 'Done', tone: 'green' },
];
export const activityStatus = (k) => ACTIVITY_STATUS.find((s) => s.key === k) || ACTIVITY_STATUS[0];
/** Activity yang sudah masuk antrian kerja (bukan backlog, belum selesai) — untuk follow up & reminder. */
export const isActiveWork = (a) => a && !['backlog', 'done'].includes(a.status);

export const PRIORITIES = [
  { key: 'high', label: 'High', tone: 'red' },
  { key: 'medium', label: 'Medium', tone: 'amber' },
  { key: 'low', label: 'Low', tone: 'gray' },
];
export const priorityOf = (k) => PRIORITIES.find((p) => p.key === k) || PRIORITIES[1];

export const TONES = ['gray', 'blue', 'green', 'amber', 'red', 'purple', 'teal'];
