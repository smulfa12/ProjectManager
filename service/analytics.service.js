/**
 * Analytics Service — tren utilisasi tim, tren SLA PRL, dan estimasi vs realisasi mandays.
 *
 * Catatan perhitungan (tidak ada timesheet di aplikasi ini):
 *  - Utilisasi bulan lalu memakai tanggal AKTUAL activity (bila ada), selain itu tanggal target.
 *    Jam/hari = Alokasi → Estimasi jam → default per jenis (sama dengan %workload dashboard).
 *  - Realisasi mandays = hari kerja aktual activity project × jam/hari ÷ 8.
 */
import * as store from './store.service.js';
import * as projects from './project.service.js';
import * as activities from './activity.service.js';
import * as leaves from './leave.service.js';
import * as master from './master.service.js';
import * as sla from './sla.service.js';
import * as sdlc from './sdlc.service.js';
import * as mandays from './mandays.service.js';
import { today, toISODate, workDays } from './format.service.js';

const pad = (n) => String(n).padStart(2, '0');
export const monthRange = (y, m) => ({ from: `${y}-${pad(m)}-01`, to: toISODate(new Date(y, m, 0)) });

/* ---------- Utilisasi ---------- */

/** Activity dengan tanggal aktual (bila ada) — untuk menghitung beban bulan yang sudah lewat. */
function actualized(a) {
  const start = a.actualStart || a.planStart;
  let end = a.actualEnd || (a.actualStart && a.status !== 'done' ? (a.planEnd > today() ? a.planEnd : today()) : a.planEnd);
  if (end && start && end < start) end = start;
  return { ...a, planStart: start, planEnd: end };
}

/**
 * Utilisasi member per bulan dalam satu tahun.
 * → { months: [1..12], rows: [{ member, values: [{ pct, hours, capacity }] }], avg: [pct per bulan] }
 */
export function utilization({ year, team = '', clientId = '' }) {
  const members = store
    .all('members')
    .filter((m) => m.active !== false && m.role !== 'admin' && (!team || m.team === team) && (!clientId || (m.clientIds || []).includes(clientId)))
    .sort((a, b) => a.name.localeCompare(b.name));
  const acts = activities.list().filter((a) => a.memberId && a.planStart && a.planEnd).map(actualized);
  const months = Array.from({ length: 12 }, (_, i) => i + 1);
  const rows = members.map((m) => {
    const mine = acts.filter((a) => a.memberId === m.id);
    const values = months.map((mo) => {
      const r = monthRange(year, mo);
      const hours = mine
        .filter((a) => a.planStart <= r.to && a.planEnd >= r.from)
        .reduce((s, a) => s + activities.workloadOf(a, r).hours, 0);
      const days = Math.max(0, workDays(r.from, r.to) - leaves.leaveDays(m.id, r.from, r.to));
      const capacity = days * (Number(m.dailyHours) || 8);
      return { hours, capacity, pct: capacity ? Math.round((hours / capacity) * 100) : 0 };
    });
    return { member: m, values };
  });
  const avg = months.map((_, i) => {
    const h = rows.reduce((s, r) => s + r.values[i].hours, 0);
    const c = rows.reduce((s, r) => s + r.values[i].capacity, 0);
    return c ? Math.round((h / c) * 100) : 0;
  });
  return { months, rows, avg };
}

/* ---------- SLA PRL ---------- */

/** Ringkasan SLA PRL per bulan lapor. */
export function slaTrend({ year, clientId = '' }) {
  const rows = projects.list().filter((p) => sla.applies(p) && (!clientId || p.clientId === clientId));
  const months = Array.from({ length: 12 }, (_, i) => i + 1).map((mo) => {
    const key = `${year}-${pad(mo)}`;
    const list = rows.filter((p) => (sla.reportedAt(p) ? toISODate(new Date(sla.reportedAt(p))) : p.date || '').startsWith(key));
    const st = list.map((p) => sla.status(p));
    const rate = (k) => {
      const done = st.filter((s) => ['met', 'breached'].includes(s[k].key) || s[k].key === 'overdue');
      const met = done.filter((s) => s[k].key === 'met').length;
      return { total: done.length, met, pct: done.length ? Math.round((met / done.length) * 100) : null };
    };
    const hrs = list.map((p) => sla.actualHours(p, p.permDoneAt)).filter((h) => h !== '');
    return {
      month: mo,
      tickets: list.length,
      temp: rate('temp'),
      perm: rate('perm'),
      overdue: st.filter((s) => s.temp.key === 'overdue' || s.perm.key === 'overdue').length,
      avgHours: hrs.length ? Math.round((hrs.reduce((s, h) => s + h, 0) / hrs.length) * 10) / 10 : null,
      byPriority: master.prlPriorities().map((pr) => list.filter((p) => p.priority === pr).length),
    };
  });
  const sum = (k) => months.reduce((s, m) => s + m[k].total, 0);
  const met = (k) => months.reduce((s, m) => s + m[k].met, 0);
  return {
    months,
    tickets: months.reduce((s, m) => s + m.tickets, 0),
    temp: sum('temp') ? Math.round((met('temp') / sum('temp')) * 100) : null,
    perm: sum('perm') ? Math.round((met('perm') / sum('perm')) * 100) : null,
    overdue: months.reduce((s, m) => s + m.overdue, 0),
  };
}

/* ---------- Estimasi vs Realisasi ---------- */

/** Komponen mandays (dev/sit/uat/…) dari nama step / judul activity. */
function partOf(a) {
  const name = sdlc.stepName(a) || a.title || '';
  return mandays.PARTS.find((x) => x.match && x.match.test(name))?.key || 'other';
}

/** Realisasi satu activity: hari kerja aktual × jam/hari ÷ 8. */
function actualMd(a) {
  if (!a.actualStart) return 0;
  const end = a.actualEnd || (a.status === 'done' ? a.actualStart : today());
  const days = workDays(a.actualStart, end < a.actualStart ? a.actualStart : end);
  const w = activities.workloadOf({ ...a, planStart: a.actualStart, planEnd: end }, { from: a.actualStart, to: end });
  return (days * w.perDay) / 8;
}

/**
 * Estimasi vs realisasi per project (yang punya Mandays).
 * year = tahun Date project ('' = semua). closedOnly = hanya yang sudah selesai.
 */
export function estimateVsActual({ year = '', clientId = '', closedOnly = false } = {}) {
  const acts = activities.list();
  return projects
    .list()
    .filter((p) => Number(p.mandays) > 0 && !master.isNoCost(p.type) && (!clientId || p.clientId === clientId) && (!year || String(p.date || '').startsWith(String(year))))
    .filter((p) => !closedOnly || master.isClosed(p.status))
    .map((p) => {
      const revs = mandays.revisions(p);
      const initial = revs[0]?.total || Number(p.mandays);
      const final = Number(p.mandays);
      const mine = acts.filter((a) => a.projectId === p.id && !String(a.id).startsWith('sla-'));
      const started = mine.filter((a) => a.actualStart);
      const parts = {};
      started.forEach((a) => {
        const k = partOf(a);
        parts[k] = (parts[k] || 0) + actualMd(a);
      });
      const actual = Object.values(parts).reduce((s, v) => s + v, 0);
      const cur = mandays.current(p);
      const est = cur ? cur.md : {};
      const firstStart = started.map((a) => a.actualStart).sort()[0] || '';
      const lastEnd = mine.every((a) => a.status === 'done') ? mine.map((a) => a.actualEnd).filter(Boolean).sort().slice(-1)[0] || '' : '';
      return {
        project: p,
        initial,
        final,
        nego: initial - final,
        actual: Math.round(actual * 10) / 10,
        diff: Math.round((actual - final) * 10) / 10,
        pct: final ? Math.round(((actual - final) / final) * 100) : null,
        parts: Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, Math.round(v * 10) / 10])),
        est,
        activities: mine.length,
        startedCount: started.length,
        closed: master.isClosed(p.status),
        duration: firstStart ? workDays(firstStart, lastEnd || today()) : 0,
        targetDays: p.startDate && p.target ? workDays(p.startDate, p.target) : 0,
      };
    })
    .sort((a, b) => (b.pct ?? -999) - (a.pct ?? -999));
}

/** Ringkasan estimasi vs realisasi per komponen (dev/sit/uat/…) dari baris estimateVsActual. */
export function partSummary(rows) {
  return [...mandays.PARTS.map((x) => ({ key: x.key, label: x.label })), { key: 'other', label: 'Lainnya (tanpa komponen)' }].map((x) => ({
    ...x,
    est: Math.round(rows.reduce((s, r) => s + (Number(r.est?.[x.key]) || 0), 0) * 10) / 10,
    actual: Math.round(rows.reduce((s, r) => s + (r.parts[x.key] || 0), 0) * 10) / 10,
  }));
}

export const yearsOfProjects = () => [...new Set(projects.list().map((p) => String(p.date || '').slice(0, 4)).filter((y) => /^\d{4}$/.test(y)))].sort();
